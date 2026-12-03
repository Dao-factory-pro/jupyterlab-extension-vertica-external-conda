"""Connexions VerticaPy : liste, sessions en lecture seule, fermeture (lot 1).

Les connexions viennent du fichier au format VerticaPy, lu par le seul module ``connection_file``
(EXG-L1-02, CA-L1-02, D-48) : ce module-ci ne connait ni son emplacement ni son format.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any

from .errors import ExplorerError
from .secrets_filter import sanitize

LOG = logging.getLogger("jupyterlab_vertica_explorer")

IDLE_TIMEOUT_SECONDS = 15 * 60

# A valider sur le Vertica reel (Q-10) : instruction exacte de session en lecture seule.
READ_ONLY_STATEMENT = "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY"

_AUTH_MARKERS = (
    "authentication",
    "auth failed",
    "password",
    "kerberos",
    "gssapi",
    "ticket",
    "token",
    "access denied",
    "credentials",
    "oauth",
)

WRITE_SUFFIX = "\x00write"
CATALOG_SUFFIX = "\x00catalog"


def write_key(name: str) -> str:
    """Cle de la session d'ecriture d'une connexion (distincte de la session de lecture)."""
    return name + WRITE_SUFFIX


def catalog_key(name: str) -> str:
    """Cle de la session du catalogue (D-73) : lectures de ``v_catalog`` seulement."""
    return name + CATALOG_SUFFIX


#: ``connector(nom)`` ou, apres une authentification interactive, ``connector(nom, auth)`` (lot 14).
Connector = Callable[..., Any]
Lister = Callable[[], list[str]]


def default_lister() -> list[str]:
    """Noms des connexions du fichier de connexions (format VerticaPy)."""
    from .connection_file import available_connections

    return list(available_connections())


def default_connector(name: str, auth: dict[str, str] | None = None) -> Any:
    """Ouvre une connexion vertica_python pour la section ``name`` du fichier de connexions.

    ``auth`` (lot 14) : identite retenue apres une authentification Kerberos reussie (login et
    methode, jamais de mot de passe) ; le ticket est dans le cache de l'utilisateur du serveur.
    """
    if not auth:
        from .connection_file import vertica_connection

        return vertica_connection(name)
    import vertica_python

    from .auth import db_user
    from .connection_file import read_dsn

    info = read_dsn(name)
    info.pop("password", None)
    info["user"] = db_user(auth["login"])
    info.setdefault("kerberos_service_name", "vertica")
    info.setdefault("kerberos_host_name", str(info.get("host", "")))
    return vertica_python.connect(**info)


def map_connection_error(exc: BaseException) -> ExplorerError:
    """Traduit une erreur d'ouverture de session en erreur du modele commun."""
    if isinstance(exc, ExplorerError):
        return exc
    from .connection_file import ConnectionConfigError

    if isinstance(exc, ConnectionConfigError):
        # Message sans valeur secrete (nom de section, d'option ou de variable seulement).
        return ExplorerError(
            "CONNECTION_FAILED", f"Configuration de connexion invalide : {exc}", str(exc)
        )
    # Le message brut peut contenir une chaine de connexion : toujours filtrer.
    raw = f"{type(exc).__name__}: {exc}"
    detail = sanitize(raw)
    lowered = raw.lower()
    if any(marker in lowered for marker in _AUTH_MARKERS):
        return ExplorerError(
            "AUTH_FAILED",
            "Authentification refusée. Vérifiez votre ticket Kerberos ou votre jeton "
            "d'accès, puis reconnectez-vous.",
            detail,
        )
    return ExplorerError(
        "CONNECTION_FAILED",
        "Impossible de joindre le serveur Vertica. Vérifiez le réseau et la connexion.",
        detail,
    )


@dataclass
class Session:
    """Session ouverte sur une connexion nommee."""

    name: str
    conn: Any
    last_used: float
    closed: bool = False
    _close_lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def interrupt(self) -> None:
        """Demande a Vertica d'annuler l'instruction en cours (au mieux, ne leve jamais).

        Utilise ``Connection.cancel()`` de vertica_python (protocole d'annulation sur une
        nouvelle socket, appelable depuis un autre thread) : la requete s'arrete cote serveur
        au lieu de continuer apres une simple fermeture de socket (Q-14).
        """
        cancel = getattr(self.conn, "cancel", None)
        if cancel is None:
            return
        try:
            cancel()
        except Exception as exc:  # session deja fermee, reseau coupe...
            LOG.debug("Annulation impossible pour %s : %s", self.name, sanitize(str(exc)))

    def close(self) -> None:
        """Ferme la connexion ; idempotent, ne leve jamais."""
        with self._close_lock:
            if self.closed:
                return
            self.closed = True
        try:
            self.conn.close()
        except Exception as exc:  # fermeture au mieux
            LOG.debug("Erreur a la fermeture de la session %s : %s", self.name, sanitize(str(exc)))


class ConnectionManager:
    """Une session par connexion : ouverture a la demande, reutilisation, fermeture."""

    def __init__(
        self,
        connector: Connector = default_connector,
        lister: Lister = default_lister,
        clock: Callable[[], float] = time.monotonic,
        idle_timeout: float = IDLE_TIMEOUT_SECONDS,
        pool: ThreadPoolExecutor | None = None,
    ) -> None:
        self._connector = connector
        self._lister = lister
        self._clock = clock
        self._idle_timeout = idle_timeout
        self.pool = pool or ThreadPoolExecutor(max_workers=8, thread_name_prefix="vexp")
        self._sessions: dict[str, Session] = {}
        # Identites Kerberos retenues apres authentification : login et methode, jamais de secret.
        self._auth: dict[str, dict[str, str]] = {}
        self._lock = threading.Lock()
        self._query_locks: dict[str, asyncio.Lock] = {}
        # Deuxieme voie (D-73) : le catalogue a son propre verrou et sa propre session, pour ne pas
        # bloquer les requetes de l'utilisateur (et inversement).
        self._catalog_locks: dict[str, asyncio.Lock] = {}
        self._catalog_unavailable: set[str] = set()

    # -- liste ------------------------------------------------------------
    def list_connections(self) -> list[str]:
        """Noms tries des connexions, et rien d'autre (EXG-L1-01)."""
        try:
            return sorted(str(n) for n in self._lister())
        except Exception as exc:
            raise ExplorerError(
                "INTERNAL",
                "Impossible de lister les connexions VerticaPy.",
                sanitize(f"{type(exc).__name__}: {exc}"),
            ) from exc

    # -- sessions ---------------------------------------------------------
    def query_lock(self, name: str) -> asyncio.Lock:
        """Verrou de serialisation des requetes d'une connexion (RT-06)."""
        lock = self._query_locks.get(name)
        if lock is None:
            lock = self._query_locks[name] = asyncio.Lock()
        return lock

    def catalog_lock(self, name: str) -> asyncio.Lock:
        """Verrou de la voie « catalogue » d'une connexion (D-73), distinct de ``query_lock``."""
        lock = self._catalog_locks.get(name)
        if lock is None:
            lock = self._catalog_locks[name] = asyncio.Lock()
        return lock

    def catalog_channel_available(self, name: str) -> bool:
        """Faux si la session du catalogue ne s'ouvre pas : voie utilisateur partagée."""
        with self._lock:
            return name not in self._catalog_unavailable

    def mark_catalog_unavailable(self, name: str) -> None:
        with self._lock:
            self._catalog_unavailable.add(name)

    def get_catalog_session(self, name: str) -> Session:
        """Session de lecture reservee au catalogue (D-73) ; bloquant, hors boucle Tornado."""
        if name not in self.list_connections():
            raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
        self.close_idle()
        key = catalog_key(name)
        with self._lock:
            session = self._sessions.get(key)
            if session is not None and not session.closed:
                session.last_used = self._clock()
                return session
            self._sessions.pop(key, None)
        session = self._open(name, key=key, read_only=True)
        with self._lock:
            self._sessions[key] = session
        return session

    def get_session(self, name: str) -> Session:
        """Session ouverte pour ``name`` (bloquant : a appeler hors boucle Tornado)."""
        if name not in self.list_connections():
            raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
        self.close_idle()
        with self._lock:
            session = self._sessions.get(name)
            if session is not None and not session.closed:
                session.last_used = self._clock()
                return session
            self._sessions.pop(name, None)
        session = self._open(name)
        with self._lock:
            self._sessions[name] = session
        return session

    def get_write_session(self, name: str) -> Session:
        """Session d'ecriture distincte (lot 8, D-45) : jamais utilisee pour une lecture."""
        if name not in self.list_connections():
            raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
        self.close_idle()
        key = write_key(name)
        with self._lock:
            session = self._sessions.get(key)
            if session is not None and not session.closed:
                session.last_used = self._clock()
                return session
            self._sessions.pop(key, None)
        session = self._open(name, key=key, read_only=False)
        with self._lock:
            self._sessions[key] = session
        return session

    def _open(self, name: str, *, key: str | None = None, read_only: bool = True) -> Session:
        LOG.info(
            "Ouverture de la session %s pour la connexion %s",
            "de lecture" if read_only else "d'ecriture",
            name,
        )
        auth = self._auth.get(name)
        try:
            conn = self._connector(name, auth) if auth else self._connector(name)
        except Exception as exc:
            err = map_connection_error(exc)
            LOG.warning("Echec d'ouverture de %s : %s", name, err.code)
            raise err from exc
        session = Session(name=key or name, conn=conn, last_used=self._clock())
        if not read_only:
            return session
        try:
            cursor = conn.cursor()
            cursor.execute(READ_ONLY_STATEMENT)
        except Exception as exc:
            # Pas de repli silencieux : une session non protegee est refusee (EXG-L1-05).
            session.close()
            raise ExplorerError(
                "CONNECTION_FAILED",
                "Impossible de passer la session en lecture seule ; connexion refusée.",
                sanitize(f"{type(exc).__name__}: {exc}"),
            ) from exc
        return session

    def remember_auth(self, name: str, login: str, method: str) -> None:
        """Retient l'identite d'une connexion Kerberos (le ticket suffit a rouvrir une session)."""
        with self._lock:
            if method == "kerberos":
                self._auth[name] = {"login": login, "method": method}
            else:
                self._auth.pop(name, None)  # mot de passe : jamais conserve, on le redemandera

    def adopt_session(
        self, name: str, conn: Any, *, write: bool = False, catalog: bool = False
    ) -> Session:
        """Enregistre une connexion deja ouverte (authentification interactive, lot 14).

        Une session de lecture ou de catalogue est passee en lecture seule (EXG-L1-05).
        """
        key = write_key(name) if write else catalog_key(name) if catalog else name
        session = Session(name=key, conn=conn, last_used=self._clock())
        if not write:
            try:
                conn.cursor().execute(READ_ONLY_STATEMENT)
            except Exception as exc:
                session.close()
                raise ExplorerError(
                    "CONNECTION_FAILED",
                    "Impossible de passer la session en lecture seule ; connexion refusée.",
                    sanitize(f"{type(exc).__name__}: {exc}"),
                ) from exc
        with self._lock:
            previous = self._sessions.pop(key, None)
            self._sessions[key] = session
            if catalog:
                self._catalog_unavailable.discard(name)
        if previous is not None:
            previous.close()
        return session

    def touch(self, session: Session) -> None:
        session.last_used = self._clock()

    def discard(self, session: Session) -> None:
        """Retire et ferme une session (apres annulation, timeout ou erreur de socket)."""
        with self._lock:
            if self._sessions.get(session.name) is session:
                del self._sessions[session.name]
        session.close()

    def discard_async(self, session: Session) -> None:
        """Comme ``discard``, mais la fermeture (peut bloquer) se fait dans un thread."""
        with self._lock:
            if self._sessions.get(session.name) is session:
                del self._sessions[session.name]

        def stop() -> None:
            session.interrupt()
            session.close()

        threading.Thread(target=stop, name="vexp-close", daemon=True).start()

    def close(self, name: str) -> bool:
        """Ferme immediatement la session de ``name`` ; ``True`` si elle existait."""
        with self._lock:
            session = self._sessions.pop(name, None)
            writer = self._sessions.pop(write_key(name), None)
            cataloguer = self._sessions.pop(catalog_key(name), None)
            self._catalog_unavailable.discard(name)
        if cataloguer is not None:
            cataloguer.close()
        if writer is not None:
            writer.close()
        if session is None:
            return writer is not None or cataloguer is not None
        LOG.info("Fermeture de la session %s", name)
        session.close()
        return True

    def close_idle(self) -> list[str]:
        """Ferme les sessions inactives depuis plus de ``idle_timeout`` (EXG-L1-06)."""
        now = self._clock()
        with self._lock:
            stale = [n for n, s in self._sessions.items() if now - s.last_used > self._idle_timeout]
            sessions = [self._sessions.pop(n) for n in stale]
        for session in sessions:
            LOG.info("Fermeture de la session inactive %s", session.name)
            session.close()
        return stale

    def close_all(self) -> None:
        with self._lock:
            sessions = list(self._sessions.values())
            self._sessions.clear()
        for session in sessions:
            session.close()

    def open_session_names(self) -> list[str]:
        with self._lock:
            return sorted(
                n
                for n, s in self._sessions.items()
                if not s.closed and WRITE_SUFFIX not in n and CATALOG_SUFFIX not in n
            )

    def open_write_session_names(self) -> list[str]:
        with self._lock:
            return sorted(
                n.removesuffix(WRITE_SUFFIX)
                for n, s in self._sessions.items()
                if not s.closed and n.endswith(WRITE_SUFFIX)
            )
