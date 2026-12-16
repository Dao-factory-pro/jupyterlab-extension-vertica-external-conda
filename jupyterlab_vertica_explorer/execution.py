"""Moteur d'execution borne et annulable (lot 1, RT-05, RT-07, RT-08).

Decisions (voir docs/decisions.md) :
- D-10 : une requete a la fois par connexion ; les suivantes attendent leur tour (file FIFO).
- D-11 : annulation et timeout ferment la session cote client (repli de Q-14) ;
  la connexion est rouverte au prochain appel.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
import threading
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any, Literal

from .connections import ConnectionManager, Session
from .errors import ExplorerError
from .secrets_filter import sanitize
from .sqlscan import mask_code

LOG = logging.getLogger("jupyterlab_vertica_explorer")

# RT-01 : seules des lectures construites par le backend sont executees.
# Lot 8 : EXPLAIN et SHOW sont aussi des lectures (session en lecture seule).
_READ_ONLY_SQL = re.compile(r"^\s*(\(\s*)*(select|with|explain|show)\b", re.IGNORECASE)

Overflow = Literal["truncate", "error"]


@dataclass
class ExecutionResult:
    execution_id: str
    columns: list[str]
    rows: list[tuple[Any, ...]]
    truncated: bool
    #: Type affichable de chaque colonne (vide si le curseur ne le fournit pas).
    types: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class LoadJob:
    """Chargement d'un fichier local par ``COPY ... FROM STDIN`` (lot 31, EXG-L31-05)."""

    path: str
    copy_sql: str
    #: Creation de la table (DDL) avant le COPY ; ``drop_sql`` la defait si le COPY echoue.
    create_sql: str | None = None
    drop_sql: str | None = None


@dataclass
class _Running:
    session: Session
    cancelled: threading.Event
    loop: asyncio.AbstractEventLoop
    # Reveille la coroutine en attente quand l'annulation est demandee : un thread bloque sur
    # la socket ne se reveille pas toujours quand on ferme la connexion (observe sur Vertica reel).
    wakeup: asyncio.Event
    done: bool = False


def assert_read_only(sql: str) -> None:
    """Refuse tout ce qui n'est pas une lecture ou qui contient plusieurs instructions (RT-01).

    L'analyse ignore les chaines, identifiants et commentaires (``mask_code``) : un ``;`` dedans ne
    compte pas, et un commentaire en tete n'empeche pas de reconnaitre le premier mot (C8).
    """
    code = mask_code(sql)
    if not _READ_ONLY_SQL.match(code) or ";" in code.strip().rstrip(";"):
        raise ExplorerError(
            "INVALID_REQUEST", "Seules les requêtes de lecture sont autorisées.", ""
        )


#: Fonction appelee avec chaque paquet de lignes lu (lecture « au fil de l'eau », lot 20).
RowConsumer = Callable[[list[tuple[Any, ...]]], None]

#: Lignes lues par paquet quand un ``consumer`` est donne.
STREAM_BATCH_ROWS = 20_000


class _CatalogChannelUnavailable(Exception):
    """La session du catalogue ne s'ouvre pas : repli sur la voie utilisateur (D-73)."""


class Executor:
    """Execute des requetes sur les sessions du ``ConnectionManager``."""

    def __init__(self, manager: ConnectionManager) -> None:
        self.manager = manager
        self._running: dict[str, _Running] = {}
        # Groupes d'executions (ex. plusieurs requetes d'un meme calcul de statistiques) : une
        # annulation par identifiant les arrete toutes, y compris entre deux requetes.
        self._groups: dict[str, threading.Event] = {}
        self._lock = threading.Lock()

    @contextlib.contextmanager
    def group(self, execution_id: str) -> Iterator[None]:
        """Regroupe plusieurs ``execute`` sous un meme identifiant annulable (EXG-L7-10)."""
        flag = threading.Event()
        with self._lock:
            self._groups[execution_id] = flag
        try:
            yield
        finally:
            with self._lock:
                self._groups.pop(execution_id, None)

    def _group_cancelled(self, execution_id: str) -> bool:
        with self._lock:
            flag = self._groups.get(execution_id)
        return flag is not None and flag.is_set()

    async def execute(
        self,
        connection: str,
        sql: str,
        params: dict[str, Any] | tuple[Any, ...] | list[Any] | None = None,
        *,
        max_rows: int,
        timeout: float,
        on_overflow: Overflow = "truncate",
        execution_id: str | None = None,
        write: bool = False,
        channel: str = "user",
        consumer: RowConsumer | None = None,
        load: LoadJob | None = None,
    ) -> ExecutionResult:
        """Execute ``sql`` ; leve ``TIMEOUT``, ``LIMIT_EXCEEDED`` ou ``CANCELLED``.

        ``consumer`` (lot 20) : les lignes sont lues par paquets et remises a cette fonction, dans
        le fil d'execution de la requete ; le resultat rendu n'a alors **aucune ligne** (seul
        ``truncated`` est renseigne). La memoire ne garde qu'un paquet a la fois.

        ``load`` (lot 31) : chargement d'un fichier en flux ; ``sql`` est alors ignore, le resultat
        a deux colonnes (lignes chargees, lignes rejetees). Exige ``write=True``.

        ``write=True`` (lot 8 uniquement) utilise la session d'ecriture distincte et valide la
        transaction ; sans lui, seules des lectures passent (RT-01).

        ``channel="catalog"`` (D-73) : voie du catalogue (verrou et session propres), pour
        qu'une lecture du catalogue ne bloque pas les requetes de l'utilisateur. Si la session du
        catalogue ne peut pas s'ouvrir (authentification par mot de passe, limite de sessions), la
        lecture se replie sur la voie utilisateur.
        """
        if not write:
            assert_read_only(sql)
        if load is not None and not write:
            raise ExplorerError("INTERNAL", "Un chargement exige la session d'écriture.", "")
        if max_rows < 1 or timeout <= 0:
            raise ExplorerError("INVALID_REQUEST", "Limites d'exécution invalides.", "")
        exec_id = execution_id or uuid.uuid4().hex
        if self._group_cancelled(exec_id):
            raise ExplorerError("CANCELLED", "Exécution annulée.", "")
        if (
            channel == "catalog"
            and not write
            and self.manager.catalog_channel_available(connection)
        ):
            try:
                return await self._execute_on(
                    connection,
                    sql,
                    params,
                    max_rows,
                    timeout,
                    on_overflow,
                    exec_id,
                    False,
                    True,
                    consumer,
                    None,
                )
            except _CatalogChannelUnavailable:
                LOG.info("Session du catalogue indisponible pour %s : voie utilisateur", connection)
                self.manager.mark_catalog_unavailable(connection)
        return await self._execute_on(
            connection,
            sql,
            params,
            max_rows,
            timeout,
            on_overflow,
            exec_id,
            write,
            False,
            consumer,
            load,
        )

    async def _execute_on(
        self,
        connection: str,
        sql: str,
        params: Any,
        max_rows: int,
        timeout: float,
        on_overflow: Overflow,
        exec_id: str,
        write: bool,
        catalog: bool,
        consumer: RowConsumer | None = None,
        load: LoadJob | None = None,
    ) -> ExecutionResult:
        loop = asyncio.get_running_loop()
        lock = (
            self.manager.catalog_lock(connection)
            if catalog
            else self.manager.query_lock(connection)
        )
        try:
            await asyncio.wait_for(lock.acquire(), timeout)
        except TimeoutError as exc:
            raise ExplorerError(
                "TIMEOUT", "Connexion occupée : délai d'attente dépassé.", ""
            ) from exc
        try:
            if self._group_cancelled(exec_id):  # annule pendant l'attente du verrou
                raise ExplorerError("CANCELLED", "Exécution annulée.", "")
            if catalog:
                opener = self.manager.get_catalog_session
            else:
                opener = self.manager.get_write_session if write else self.manager.get_session
            try:
                session = await loop.run_in_executor(self.manager.pool, opener, connection)
            except ExplorerError as exc:
                if catalog and exc.code in ("AUTH_FAILED", "CONNECTION_FAILED"):
                    raise _CatalogChannelUnavailable from exc
                raise
            running = _Running(
                session=session,
                cancelled=threading.Event(),
                loop=loop,
                wakeup=asyncio.Event(),
            )
            with self._lock:
                self._running[exec_id] = running
            try:
                return await self._run(
                    loop,
                    running,
                    exec_id,
                    sql,
                    params,
                    max_rows,
                    timeout,
                    on_overflow,
                    write,
                    consumer,
                    load,
                )
            finally:
                running.done = True
                with self._lock:
                    self._running.pop(exec_id, None)
        finally:
            lock.release()

    async def _run(
        self,
        loop: asyncio.AbstractEventLoop,
        running: _Running,
        exec_id: str,
        sql: str,
        params: Any,
        max_rows: int,
        timeout: float,
        on_overflow: Overflow,
        write: bool = False,
        consumer: RowConsumer | None = None,
        load: LoadJob | None = None,
    ) -> ExecutionResult:
        session = running.session
        if load is not None:
            future = loop.run_in_executor(self.manager.pool, self._blocking_load, session, load)
        else:
            future = loop.run_in_executor(
                self.manager.pool, self._blocking, session, sql, params, max_rows, write, consumer
            )
        shielded = asyncio.ensure_future(asyncio.shield(future))
        waiter = asyncio.ensure_future(running.wakeup.wait())
        try:
            done, _ = await asyncio.wait(
                {shielded, waiter}, timeout=timeout, return_when=asyncio.FIRST_COMPLETED
            )
        except asyncio.CancelledError:
            self._abort(session)
            self._swallow(future)
            self._swallow(shielded)
            raise
        finally:
            waiter.cancel()
        if shielded not in done:
            # Timeout ou annulation : le thread peut rester bloque, on ne l'attend pas.
            self._abort(session)
            self._swallow(future)
            self._swallow(shielded)
            if running.cancelled.is_set():
                raise ExplorerError("CANCELLED", "Exécution annulée.", "")
            raise ExplorerError("TIMEOUT", f"La requête a dépassé le délai de {timeout:g} s.", "")
        try:
            columns, rows, more, types = shielded.result()
        except ExplorerError:
            raise
        except Exception as exc:
            if running.cancelled.is_set():
                raise ExplorerError("CANCELLED", "Exécution annulée.", "") from exc
            if _is_socket_error(exc):
                self.manager.discard_async(session)
            raise ExplorerError(
                "INTERNAL",
                "Erreur lors de l'exécution de la requête.",
                sanitize(f"{type(exc).__name__}: {exc}"),
            ) from exc
        if running.cancelled.is_set():
            raise ExplorerError("CANCELLED", "Exécution annulée.", "")
        self.manager.touch(session)
        if more and on_overflow == "error":
            raise ExplorerError(
                "LIMIT_EXCEEDED", f"Plus de {max_rows} lignes ; résultat refusé.", ""
            )
        return ExecutionResult(exec_id, columns, rows, truncated=more, types=types)

    @staticmethod
    def _blocking(
        session: Session,
        sql: str,
        params: Any,
        max_rows: int,
        write: bool = False,
        consumer: RowConsumer | None = None,
    ) -> tuple[list[str], list[tuple[Any, ...]], bool, list[str]]:
        cursor = session.conn.cursor()
        try:
            try:
                cursor.execute(sql, params) if params else cursor.execute(sql)
                description = list(cursor.description or [])
                columns = [d[0] if isinstance(d, (tuple, list)) else d.name for d in description]
                types = [_type_name(d) for d in description]
                if description and consumer is not None:
                    return columns, [], _stream(cursor, consumer, max_rows), types
                if description:
                    fetched = cursor.fetchmany(max_rows + 1)
                    rows = [tuple(r) for r in fetched[:max_rows]]
                    more = len(fetched) > max_rows
                else:  # instruction sans jeu de resultats (DDL...)
                    rows, more = [], False
                if write:
                    session.conn.commit()
            except BaseException:
                if write:
                    with contextlib.suppress(Exception):
                        session.conn.rollback()
                raise
            return columns, rows, more, types
        finally:
            with contextlib.suppress(Exception):  # session possiblement deja fermee
                cursor.close()

    @staticmethod
    def _blocking_load(
        session: Session, load: LoadJob
    ) -> tuple[list[str], list[tuple[Any, ...]], bool, list[str]]:
        """Chargement en flux : le fichier est lu par blocs, jamais charge entierement en memoire.

        Un echec (ou une annulation, qui ferme la session) annule la transaction du COPY ; la table
        creee juste avant est supprimee si la session est encore utilisable.
        """
        cursor = session.conn.cursor()
        created = False
        try:
            try:
                if load.create_sql:
                    cursor.execute(load.create_sql)
                    created = True
                with open(load.path, "rb") as source:
                    cursor.copy(load.copy_sql, source)
                cursor.execute("SELECT GET_NUM_ACCEPTED_ROWS(), GET_NUM_REJECTED_ROWS()")
                row = cursor.fetchone()
                session.conn.commit()
            except BaseException:
                with contextlib.suppress(Exception):
                    session.conn.rollback()
                if created and load.drop_sql:
                    with contextlib.suppress(Exception):
                        cursor.execute(load.drop_sql)
                        session.conn.commit()
                raise
            loaded, rejected = (int(row[0]), int(row[1])) if row else (0, 0)
            return ["loaded", "rejected"], [(loaded, rejected)], False, ["int", "int"]
        finally:
            with contextlib.suppress(Exception):
                cursor.close()

    def _abort(self, session: Session) -> None:
        """Interrompt la requete en fermant la session (D-11), sans bloquer la boucle."""
        self.manager.discard_async(session)

    @staticmethod
    def _swallow(future: asyncio.Future[Any]) -> None:
        future.add_done_callback(lambda f: f.cancelled() or f.exception())

    def cancel(self, execution_id: str) -> bool:
        """Annule une execution (ou un groupe) ; ``False`` si inconnue ou terminee."""
        with self._lock:
            running = self._running.get(execution_id)
            group = self._groups.get(execution_id)
        found = False
        if group is not None:
            group.set()
            found = True
        if running is not None and not running.done:
            LOG.info("Annulation de l'execution %s", execution_id)
            running.cancelled.set()
            # La coroutine en attente est reveillee et interrompt la session (une seule fois).
            running.loop.call_soon_threadsafe(running.wakeup.set)
            found = True
        return found


def _stream(cursor: Any, consumer: RowConsumer, max_rows: int) -> bool:
    """Lit le curseur par paquets pour ``consumer`` ; vrai s'il y a plus de ``max_rows`` lignes."""
    total = 0
    while total <= max_rows:
        batch = cursor.fetchmany(min(STREAM_BATCH_ROWS, max_rows + 1 - total))
        if not batch:
            return False
        total += len(batch)
        if total > max_rows:
            consumer([tuple(r) for r in batch[: len(batch) - (total - max_rows)]])
            return True
        consumer([tuple(r) for r in batch])
    return True


def _type_name(description: Any) -> str:
    """Type affichable d'une colonne du curseur (``Integer``, ``Varchar(80)``...), ou ``""``."""
    try:
        if isinstance(description, (tuple, list)):
            code = description[1] if len(description) > 1 else None
            modifier = description[6] if len(description) > 6 else None
        else:
            code = getattr(description, "type_code", None)
            modifier = getattr(description, "type_modifier", None)
        if code is None:
            return ""
        from vertica_python.datatypes import getTypeName

        return str(getTypeName(code, modifier if modifier is not None else -1))
    except Exception:
        return ""


def _is_socket_error(exc: BaseException) -> bool:
    return isinstance(exc, (OSError, EOFError))
