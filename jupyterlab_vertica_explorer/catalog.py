"""Catalogue Vertica : schemas, tables, vues, colonnes, recherche (lots 2 et 14, P-12/P-18/P-19).

Regles :
- RT-02 : les noms recus sont **toujours** des parametres lies, jamais du SQL concatene ;
- RT-09 : pagination ``offset``/``limit`` avec ``hasMore`` ;
- EXG-L2-07 : seules les vues de ``v_catalog`` sont interrogees (aucune table utilisateur) ;
- EXG-L2-08 : la recherche par sous-chaine est litterale (pas de ``LIKE``).

Cache (P-12, D-69, D-92) : par connexion, vide au demarrage du serveur, rempli au premier besoin,
valable 24 h, actualisable en entier ou par schema. Les objets (schemas, tables, vues) se
chargent d'abord ; les colonnes se chargent **par schema, a l'ouverture du schema** (ou au
premier besoin), jamais pour tout le catalogue. Une actualisation complete (ou l'expiration)
relit les objets et ne recharge les colonnes que des schemas qui etaient charges.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from typing import Any, Literal, Protocol

from .colstore import ColumnBuilder, Packed, count, position, unpack
from .errors import ExplorerError
from .execution import ExecutionResult, RowConsumer
from .memsize import deep_size
from .sqlgen import build_select, validate_limit

Kind = Literal["table", "view", "all"]

DEFAULT_PAGE_SIZE = 200
MAX_PAGE_SIZE = 1000  # plafond applique cote serveur (RT-09)
MAX_COLUMNS = 10_000  # Vertica limite une table a 9 800 colonnes
MIN_SEARCH_LENGTH = 2
CATALOG_TIMEOUT_SECONDS = 60  # requetes ponctuelles (fiche d'objet) : 1 minute
# Chargements du catalogue (P-18) : un gros catalogue peut prendre plusieurs minutes.
CATALOG_LOAD_TIMEOUT_SECONDS = 600
CATALOG_TTL_SECONDS = 24 * 3600
MAX_CATALOG_ROWS = 2_000_000

# --- Requetes ponctuelles (fiche d'objet, hors cache) ----------------------------------
SQL_INFO_TABLE = (
    "SELECT is_temp_table, create_time FROM v_catalog.tables "
    "WHERE table_schema = %s AND table_name = %s"
)
SQL_INFO_VIEW = (
    "SELECT create_time FROM v_catalog.views WHERE table_schema = %s AND table_name = %s"
)
SQL_VIEW_DEFINITION = (
    "SELECT view_definition FROM v_catalog.views WHERE table_schema = %s AND table_name = %s"
)
#: Taille maximale du texte d'une vue rendue au navigateur (caracteres).
MAX_VIEW_DEFINITION = 200_000

# --- Chargement du cache (v_catalog uniquement) -----------------------------------------
# Droits de l'utilisateur sur chaque schema (E-06, D-115, D-116), lus dans la meme requete :
# USAGE = lecture, CREATE = ecriture. Aucune requete de catalogue supplementaire.
# HAS_SCHEMA_PRIVILEGE n'existe pas dans Vertica 25.4 (erreur 3457 observee, D-116) : les
# droits viennent de v_catalog.grants ; les roles de l'utilisateur viennent de
# v_catalog.users.all_roles (HAS_ROLE est refuse sur une colonne). Proprietaire et
# superutilisateur ont tous les droits. Pas de caractere % dans le SQL (pilote, parametres).
_ROLES_DE_L_UTILISATEUR = (
    "(SELECT ', ' || REPLACE(all_roles, '*', '') || ', ' "
    "FROM v_catalog.users WHERE user_name = CURRENT_USER())"
)


def _acces_schema_sql(privilege: str) -> str:
    """Expression booleenne : l'utilisateur courant a `privilege` (USAGE ou CREATE) sur `s`."""
    return (
        "(s.schema_owner = CURRENT_USER() "
        "OR (SELECT is_super_user FROM v_catalog.users WHERE user_name = CURRENT_USER()) "
        "OR EXISTS (SELECT 1 FROM v_catalog.grants g "
        "WHERE g.object_type = 'SCHEMA' AND g.object_name = s.schema_name "
        f"AND STRPOS(UPPER(g.privileges_description), '{privilege}') > 0 "
        "AND (LOWER(g.grantee) = 'public' OR g.grantee = CURRENT_USER() "
        f"OR STRPOS({_ROLES_DE_L_UTILISATEUR}, ', ' || g.grantee || ', ') > 0)))"
    )


SQL_LOAD_SCHEMAS = (
    "SELECT s.schema_name, s.is_system_schema, "
    f"{_acces_schema_sql('USAGE')} AS can_use, "
    f"{_acces_schema_sql('CREATE')} AS can_create "
    "FROM v_catalog.schemata s"
)
SQL_LOAD_TABLES = "SELECT table_schema, table_name FROM v_catalog.tables"
SQL_LOAD_VIEWS = "SELECT table_schema, table_name FROM v_catalog.views"
SQL_LOAD_TABLE_COLUMNS = (
    "SELECT table_schema, table_name, column_name, data_type, is_nullable, ordinal_position "
    "FROM v_catalog.columns"
)
SQL_LOAD_VIEW_COLUMNS = (
    "SELECT table_schema, table_name, column_name, data_type, ordinal_position "
    "FROM v_catalog.view_columns"
)
# Les memes, pour un seul schema (parametre lie).
SQL_LOAD_TABLES_OF = "SELECT table_schema, table_name FROM v_catalog.tables WHERE table_schema = %s"
SQL_LOAD_VIEWS_OF = "SELECT table_schema, table_name FROM v_catalog.views WHERE table_schema = %s"
SQL_LOAD_TABLE_COLUMNS_OF = (
    "SELECT table_schema, table_name, column_name, data_type, is_nullable, ordinal_position "
    "FROM v_catalog.columns WHERE table_schema = %s"
)
SQL_LOAD_VIEW_COLUMNS_OF = (
    "SELECT table_schema, table_name, column_name, data_type, ordinal_position "
    "FROM v_catalog.view_columns WHERE table_schema = %s"
)

ALL_QUERIES = {
    "info_table": SQL_INFO_TABLE,
    "info_view": SQL_INFO_VIEW,
    "load_schemas": SQL_LOAD_SCHEMAS,
    "load_tables": SQL_LOAD_TABLES,
    "load_views": SQL_LOAD_VIEWS,
    "load_table_columns": SQL_LOAD_TABLE_COLUMNS,
    "load_view_columns": SQL_LOAD_VIEW_COLUMNS,
    "load_tables_of": SQL_LOAD_TABLES_OF,
    "load_views_of": SQL_LOAD_VIEWS_OF,
    "load_table_columns_of": SQL_LOAD_TABLE_COLUMNS_OF,
    "load_view_columns_of": SQL_LOAD_VIEW_COLUMNS_OF,
}


class SupportsExecute(Protocol):
    async def execute(
        self,
        connection: str,
        sql: str,
        params: Any = None,
        *,
        max_rows: int,
        timeout: float,
        channel: str = "user",
        consumer: RowConsumer | None = None,
    ) -> ExecutionResult: ...


def _not_found(what: str, name: str) -> ExplorerError:
    return ExplorerError("OBJECT_NOT_FOUND", f"{what} introuvable : {name}", "")


def _access_of(row: tuple[Any, ...]) -> str:
    """Droit sur un schema : CREATE = ecriture, USAGE seul = lecture, sinon aucun."""
    if len(row) < 4:
        return "read"
    if _as_bool(row[3]):
        return "write"
    return "read" if _as_bool(row[2]) else "none"


def _set_schemas(entry: _Entry, rows: list[tuple[Any, ...]]) -> None:
    entry.schemas = {str(r[0]): _as_bool(r[1]) for r in rows}
    entry.access = {str(r[0]): _access_of(r) for r in rows}


def _failed(task: asyncio.Task[Any]) -> bool:
    return not task.cancelled() and task.exception() is not None


def _matches(q: str, text: str) -> bool:
    """Recherche par sous-chaine litterale, insensible a la casse (EXG-L2-08)."""
    return q.lower() in text.lower()


class _Entry:
    """Catalogue d'une connexion : schemas, objets, colonnes et les taches qui les chargent."""

    def __init__(self, loaded_at: float) -> None:
        self.loaded_at = loaded_at
        self.schemas: dict[str, bool] = {}  # nom -> schema systeme ?
        self.access: dict[str, str] = {}  # nom -> 'write' | 'read' | 'none' (E-06)
        self.objects: dict[str, list[tuple[str, str]]] = {}  # schema -> [(nom, genre)]
        self.kinds: dict[tuple[str, str], str] = {}  # (schema, nom) -> genre
        self.columns: dict[tuple[str, str], Packed] = {}  # colonnes rangees en colonnes (lot 20)
        self.columns_ready_schemas: set[str] = set()  # schemas dont les colonnes sont chargees
        self.objects_task: asyncio.Task[None] | None = None
        self.restore_task: asyncio.Task[None] | None = None  # colonnes des schemas deja charges
        self.schema_tasks: dict[str, asyncio.Task[None]] = {}

    def cancel(self) -> None:
        tasks = [self.objects_task, self.restore_task, *self.schema_tasks.values()]
        for task in tasks:
            if task is not None and not task.done():
                task.cancel()


class Catalog:
    """Lecture du catalogue via le moteur d'execution du lot 1, servie par un cache par connexion.

    - ``schemas``, ``objects``, ``search`` attendent schemas, tables et vues ;
    - ``columns`` et ``search_columns(schema=…)`` attendent les colonnes **de ce schema** ;
      ``search_columns`` sans schema ne cherche que dans les schemas dont les colonnes sont
      chargees (D-92) ;
    - ``object_info`` (type temporaire, date de creation) reste une requete directe.
    """

    def __init__(
        self,
        executor: SupportsExecute,
        timeout: float = CATALOG_TIMEOUT_SECONDS,
        *,
        clock: Callable[[], float] = time.time,
        ttl_seconds: float = CATALOG_TTL_SECONDS,
    ):
        self._executor = executor
        self._timeout = timeout
        self._clock = clock
        self._ttl = ttl_seconds
        self._entries: dict[str, _Entry] = {}

    async def _query(
        self,
        connection: str,
        sql: str,
        params: tuple[Any, ...],
        max_rows: int,
        timeout: float | None = None,
    ) -> list[tuple[Any, ...]]:
        result = await self._executor.execute(
            connection,
            sql,
            params,
            max_rows=max_rows,
            timeout=timeout or self._timeout,
            channel="catalog",
        )
        return result.rows

    async def _stream(
        self,
        connection: str,
        sql: str,
        params: tuple[Any, ...],
        consumer: RowConsumer,
    ) -> None:
        """Lit une requete par paquets (la memoire ne garde qu'un paquet, lot 20)."""
        result = await self._executor.execute(
            connection,
            sql,
            params,
            max_rows=MAX_CATALOG_ROWS,
            timeout=CATALOG_LOAD_TIMEOUT_SECONDS,
            channel="catalog",
            consumer=consumer,
        )
        if result.rows:  # executeur sans lecture au fil de l'eau : les lignes arrivent d'un bloc
            consumer(result.rows)

    # -- cache : entree et etat --------------------------------------------------------
    def _entry(self, connection: str, scope: set[str] | None = None) -> _Entry:
        """Entree valide ; creee et chargee si absente ou expiree.

        ``scope`` : schemas dont les colonnes etaient chargees ; elles sont relues (et elles
        seules) apres les objets. A defaut, ceux de l'entree expiree.
        """
        entry = self._entries.get(connection)
        if entry is not None and self._clock() - entry.loaded_at < self._ttl:
            return entry
        if entry is not None:
            entry.cancel()
            if scope is None:
                scope = set(entry.columns_ready_schemas)
        entry = _Entry(self._clock())
        self._entries[connection] = entry
        entry.objects_task = asyncio.ensure_future(self._load_objects(connection, entry))
        if scope:
            entry.restore_task = asyncio.ensure_future(
                self._restore_columns(connection, entry, sorted(scope))
            )
        return entry

    def _drop(self, connection: str, entry: _Entry) -> None:
        if self._entries.get(connection) is entry:
            del self._entries[connection]

    async def _objects_ready(self, connection: str) -> _Entry:
        entry = self._entry(connection)
        assert entry.objects_task is not None
        try:
            await asyncio.shield(entry.objects_task)
        except asyncio.CancelledError:
            raise
        except Exception:
            self._drop(connection, entry)
            raise
        return entry

    async def _loaded_columns_ready(self, connection: str) -> _Entry:
        """Entree dont les chargements de colonnes en cours sont termines (recherche globale)."""
        entry = await self._objects_ready(connection)
        pending = [t for t in (entry.restore_task, *entry.schema_tasks.values()) if t is not None]
        for task in pending:
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                raise
            except Exception:
                continue  # un schema en echec reste simplement non charge
        return entry

    def _prefetch_schema_columns(self, connection: str, entry: _Entry, schema: str) -> None:
        """Lance, sans attendre, le chargement des colonnes d'un schema qu'on ouvre."""
        if schema in entry.columns_ready_schemas:
            return
        task = entry.schema_tasks.get(schema)
        if task is None or task.done():
            task = asyncio.ensure_future(self._load_schema_columns(connection, entry, schema))
            entry.schema_tasks[schema] = task
            task.add_done_callback(lambda t: t.cancelled() or t.exception())  # erreur lue

    async def _schema_columns_ready(self, connection: str, schema: str) -> _Entry:
        """Colonnes d'un seul schema : chargees a la demande, sans attendre les autres."""
        entry = await self._objects_ready(connection)
        if schema not in entry.schemas:
            raise _not_found("Schéma", schema)
        if schema in entry.columns_ready_schemas:
            return entry
        task = entry.schema_tasks.get(schema)
        if task is None or task.done():
            task = asyncio.ensure_future(self._load_schema_columns(connection, entry, schema))
            entry.schema_tasks[schema] = task
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            raise
        except Exception:
            entry.schema_tasks.pop(schema, None)
            raise
        return entry

    # -- chargements -------------------------------------------------------------------
    async def _load_objects(self, connection: str, entry: _Entry) -> None:
        schemas = await self._query(
            connection, SQL_LOAD_SCHEMAS, (), MAX_CATALOG_ROWS, CATALOG_LOAD_TIMEOUT_SECONDS
        )
        _set_schemas(entry, schemas)
        for genre, sql in (("table", SQL_LOAD_TABLES), ("view", SQL_LOAD_VIEWS)):
            rows = await self._query(
                connection, sql, (), MAX_CATALOG_ROWS, CATALOG_LOAD_TIMEOUT_SECONDS
            )
            for schema, name in rows:
                entry.objects.setdefault(str(schema), []).append((str(name), genre))
                entry.kinds[(str(schema), str(name))] = genre
        for items in entry.objects.values():
            items.sort()

    async def _fetch_columns(
        self, connection: str, params: tuple[Any, ...], sql_tables: str, sql_views: str
    ) -> dict[tuple[str, str], Packed]:
        """Colonnes lues par ``sql_*`` au fil de l'eau ; une seule forme pour tous les chemins."""
        builder = ColumnBuilder()

        def take_tables(rows: list[tuple[Any, ...]]) -> None:
            for schema, name, column, dtype, nullable, position_ in rows:
                builder.add(schema, name, column, dtype, _as_bool(nullable), int(position_))

        def take_views(rows: list[tuple[Any, ...]]) -> None:
            # v_catalog.view_columns ne donne pas la nullabilite : valeur prudente (Q-12).
            for schema, name, column, dtype, position_ in rows:
                builder.add(schema, name, column, dtype, True, int(position_))

        await self._stream(connection, sql_tables, params, take_tables)
        await self._stream(connection, sql_views, params, take_views)
        return builder.freeze()

    async def _restore_columns(self, connection: str, entry: _Entry, schemas: list[str]) -> None:
        """Recharge les colonnes des schemas qui l'etaient avant l'actualisation (meme perimetre).

        Ne leve jamais : un schema en echec reste non charge et se rechargera a la demande.
        """
        try:
            assert entry.objects_task is not None
            await entry.objects_task
        except asyncio.CancelledError:
            raise
        except Exception:
            return  # l'echec des objets est signale par le statut
        for schema in schemas:
            if schema not in entry.schemas or schema in entry.columns_ready_schemas:
                continue
            try:
                await self._schema_columns_ready(connection, schema)
            except asyncio.CancelledError:
                raise
            except Exception:
                continue

    async def _replace_schema_columns(
        self, entry: _Entry, schema: str, fresh: dict[tuple[str, str], Packed]
    ) -> None:
        for key in [k for k in entry.columns if k[0] == schema]:
            del entry.columns[key]
        entry.columns.update(fresh)
        entry.columns_ready_schemas.add(schema)

    async def _load_schema_columns(self, connection: str, entry: _Entry, schema: str) -> None:
        fresh = await self._fetch_columns(
            connection, (schema,), SQL_LOAD_TABLE_COLUMNS_OF, SQL_LOAD_VIEW_COLUMNS_OF
        )
        await self._replace_schema_columns(entry, schema, fresh)

    # -- actualisation ------------------------------------------------------------------
    async def refresh(self, connection: str) -> dict[str, Any]:
        """Actualisation complete : objets relus, colonnes relues sur le meme perimetre."""
        old = self._entries.pop(connection, None)
        scope: set[str] = set()
        if old is not None:
            old.cancel()
            scope = set(old.columns_ready_schemas)
        self._entry(connection, scope)
        return self.status(connection)

    async def refresh_schema(self, connection: str, schema: str) -> dict[str, Any]:
        """Actualise un seul schema (objets et colonnes) sans relire le reste du catalogue."""
        entry = await self._objects_ready(connection)
        for task in (entry.schema_tasks.pop(schema, None),):
            if task is not None and not task.done():
                task.cancel()
        # La liste des schemas est petite : on la relit, un schema nouveau est alors reconnu.
        schemas = await self._query(
            connection, SQL_LOAD_SCHEMAS, (), MAX_CATALOG_ROWS, CATALOG_LOAD_TIMEOUT_SECONDS
        )
        _set_schemas(entry, schemas)
        if schema not in entry.schemas:
            raise _not_found("Schéma", schema)
        tables = await self._query(
            connection,
            SQL_LOAD_TABLES_OF,
            (schema,),
            MAX_CATALOG_ROWS,
            CATALOG_LOAD_TIMEOUT_SECONDS,
        )
        views = await self._query(
            connection, SQL_LOAD_VIEWS_OF, (schema,), MAX_CATALOG_ROWS, CATALOG_LOAD_TIMEOUT_SECONDS
        )
        fresh = await self._fetch_columns(
            connection, (schema,), SQL_LOAD_TABLE_COLUMNS_OF, SQL_LOAD_VIEW_COLUMNS_OF
        )
        items = [(str(n), "table") for _, n in tables] + [(str(n), "view") for _, n in views]
        for key in [k for k in entry.kinds if k[0] == schema]:
            del entry.kinds[key]
        for name, genre in items:
            entry.kinds[(schema, name)] = genre
        entry.objects[schema] = sorted(items)
        await self._replace_schema_columns(entry, schema, fresh)
        return self.status(connection)

    def status(self, connection: str, *, with_size: bool = False) -> dict[str, Any]:
        """Etat du cache d'une connexion, sans rien charger.

        ``with_size`` ajoute ``sizeBytes`` : estimation de la memoire du cache, a la demande.
        """
        entry = self._entries.get(connection)
        if entry is None or self._clock() - entry.loaded_at >= self._ttl:
            return {
                "status": "absent",
                "loadedAt": None,
                "expiresAt": None,
                "counts": None,
                "columnsSchemas": [],
            }
        objects = entry.objects_task
        objects_done = objects is not None and objects.done()
        objects_failed = objects_done and objects is not None and _failed(objects)
        pending = (entry.restore_task, *entry.schema_tasks.values())
        restoring = any(t is not None and not t.done() for t in pending)
        if objects_failed:
            state = "error"
        elif not objects_done:
            state = "loading"
        elif restoring:
            state = "objects"
        else:
            state = "ready"
        body: dict[str, Any] = {
            "status": state,
            "loadedAt": entry.loaded_at,
            "expiresAt": entry.loaded_at + self._ttl,
            "counts": {
                "schemas": len(entry.schemas),
                "objects": sum(len(v) for v in entry.objects.values()),
                "columns": sum(count(v) for v in entry.columns.values()),
            },
            "columnsSchemas": sorted(entry.columns_ready_schemas),
        }
        if with_size:
            body["sizeBytes"] = deep_size(entry.schemas, entry.objects, entry.kinds, entry.columns)
        return body

    # -- schemas ------------------------------------------------------------------------
    async def schemas(self, connection: str, include_system: bool = False) -> dict[str, Any]:
        entry = await self._objects_ready(connection)
        names = sorted(n for n, system in entry.schemas.items() if include_system or not system)
        return {"schemas": [{"name": n, "access": entry.access.get(n, "read")} for n in names]}

    # -- objets -------------------------------------------------------------------------
    async def objects(
        self,
        connection: str,
        schema: str,
        *,
        kind: Kind = "all",
        q: str = "",
        offset: int = 0,
        limit: int = DEFAULT_PAGE_SIZE,
    ) -> dict[str, Any]:
        if kind not in ("table", "view", "all"):
            raise ExplorerError("INVALID_REQUEST", f"Valeur de kind invalide : {kind}", "")
        offset, limit = validate_page(offset, limit)
        entry = await self._objects_ready(connection)
        if schema not in entry.schemas:
            raise _not_found("Schéma", schema)
        self._prefetch_schema_columns(connection, entry, schema)  # ouverture du schema (D-92)
        selected = [
            (name, genre)
            for name, genre in entry.objects.get(schema, [])
            if (kind == "all" or genre == kind) and (q == "" or _matches(q, name))
        ]
        page = selected[offset : offset + limit + 1]
        items = [{"name": n, "kind": g, "comment": None} for n, g in page[:limit]]
        return {"items": items, "offset": offset, "limit": limit, "hasMore": len(page) > limit}

    # -- colonnes -----------------------------------------------------------------------
    async def columns(self, connection: str, schema: str, name: str) -> dict[str, Any]:
        entry = await self._schema_columns_ready(connection, schema)
        if (schema, name) not in entry.kinds:
            raise _not_found("Objet", f"{schema}.{name}")
        return {"columns": unpack(entry.columns.get((schema, name)), MAX_COLUMNS)}

    # -- fiche d'un objet (EXG-L2-11) ---------------------------------------------------
    async def object_info(self, connection: str, schema: str, name: str) -> dict[str, Any]:
        """Type (table, table temporaire, vue) et date de creation d'un objet (requete directe)."""
        entry = await self._objects_ready(connection)
        genre = entry.kinds.get((schema, name))
        if genre is None:
            raise _not_found("Objet", f"{schema}.{name}")
        if genre == "table":
            rows = await self._query(connection, SQL_INFO_TABLE, (schema, name), 1)
            temporary = bool(rows and _as_bool(rows[0][0]))
            created = rows[0][1] if rows else None
        else:
            rows = await self._query(connection, SQL_INFO_VIEW, (schema, name), 1)
            temporary = False
            created = rows[0][0] if rows else None
        if created is not None and hasattr(created, "isoformat"):
            created = created.isoformat()
        return {
            "kind": genre,
            "temporary": temporary,
            "createdAt": None if created is None else str(created),
        }

    # -- code d'une vue (D-137) ---------------------------------------------------------
    async def view_definition(self, connection: str, schema: str, name: str) -> dict[str, Any]:
        """Requete qui definit une vue (``v_catalog.views.view_definition``), lecture seule."""
        entry = await self._objects_ready(connection)
        genre = entry.kinds.get((schema, name))
        if genre is None:
            raise _not_found("Objet", f"{schema}.{name}")
        if genre != "view":
            raise ExplorerError("INVALID_REQUEST", "Cet objet n'est pas une vue.", "")
        rows = await self._query(connection, SQL_VIEW_DEFINITION, (schema, name), 1)
        text = str(rows[0][0]) if rows and rows[0][0] is not None else ""
        return {
            "definition": text[:MAX_VIEW_DEFINITION],
            "truncated": len(text) > MAX_VIEW_DEFINITION,
        }

    # -- SELECT -------------------------------------------------------------------------
    async def select_sql(
        self,
        connection: str,
        schema: str,
        name: str,
        columns: list[str],
        limit: object,
    ) -> dict[str, str]:
        """Genere un SELECT apres avoir revalide objet et colonnes contre le catalogue.

        ``columns`` vide = toutes les colonnes. Ordre de position du catalogue, sans doublon.
        """
        checked_limit = validate_limit(limit)
        known = (await self.columns(connection, schema, name))["columns"]
        names = [c["name"] for c in known]
        if columns:
            unknown = [c for c in columns if c not in names]
            if unknown:
                raise ExplorerError("INVALID_REQUEST", f"Colonne inconnue : {unknown[0]}", "")
            wanted = set(columns)
            names = [n for n in names if n in wanted]
        if not names:
            raise ExplorerError("INVALID_REQUEST", "L'objet n'a aucune colonne.", "")
        return {"sql": build_select(schema, name, names, checked_limit)}

    # -- recherche ----------------------------------------------------------------------
    async def search(
        self,
        connection: str,
        q: str,
        *,
        limit: int = 100,
        include_system: bool = False,
    ) -> dict[str, Any]:
        _check_search(q, limit)
        entry = await self._objects_ready(connection)
        found = sorted(
            (schema, name, genre)
            for schema, items in entry.objects.items()
            if include_system or not entry.schemas.get(schema, False)
            for name, genre in items
            if _matches(q, name)
        )
        return {"items": [{"schema": s, "name": n, "kind": g} for s, n, g in found[:limit]]}

    async def search_columns(
        self,
        connection: str,
        q: str,
        *,
        limit: int = 200,
        schema: str | None = None,
        include_system: bool = False,
    ) -> dict[str, Any]:
        """Colonnes (tables et vues) dont le nom contient ``q`` (EXG-L2-09).

        Avec ``schema`` : seules les colonnes de ce schema sont chargees (P-19). Sans schema : la
        recherche porte sur les schemas dont les colonnes sont deja chargees (D-92).
        """
        _check_search(q, limit)
        if schema is not None:
            entry = await self._schema_columns_ready(connection, schema)
        else:
            entry = await self._loaded_columns_ready(connection)
        found: list[tuple[str, str, int, str, str, str]] = []
        for (obj_schema, obj_name), packed in entry.columns.items():
            if schema is not None and obj_schema != schema:
                continue
            if not include_system and entry.schemas.get(obj_schema, False):
                continue
            genre = entry.kinds.get((obj_schema, obj_name), "table")
            for i, column in enumerate(packed[0]):
                if _matches(q, column):
                    found.append(
                        (obj_schema, obj_name, position(packed, i), genre, column, packed[1][i])
                    )
        found.sort(key=lambda t: (t[0], t[1], t[2]))
        items = [
            {
                "schema": s,
                "object": o,
                "kind": g,
                "column": column,
                "type": dtype,
                "position": pos,
            }
            for s, o, pos, g, column, dtype in found[:limit]
        ]
        return {"items": items}


def _check_search(q: str, limit: int) -> None:
    if len(q) < MIN_SEARCH_LENGTH:
        raise ExplorerError(
            "INVALID_REQUEST",
            f"La recherche demande au moins {MIN_SEARCH_LENGTH} caractères.",
            "",
        )
    if not 1 <= limit <= MAX_PAGE_SIZE:
        raise ExplorerError("LIMIT_EXCEEDED", f"limit doit être entre 1 et {MAX_PAGE_SIZE}.", "")


def validate_page(offset: int, limit: int) -> tuple[int, int]:
    if offset < 0:
        raise ExplorerError("INVALID_REQUEST", "offset doit être positif ou nul.", "")
    if limit < 1:
        raise ExplorerError("INVALID_REQUEST", "limit doit être au moins 1.", "")
    if limit > MAX_PAGE_SIZE:
        raise ExplorerError("LIMIT_EXCEEDED", f"limit ne peut dépasser {MAX_PAGE_SIZE}.", "")
    return offset, limit


def _as_bool(value: Any) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in ("t", "true", "1", "yes")
    return bool(value)
