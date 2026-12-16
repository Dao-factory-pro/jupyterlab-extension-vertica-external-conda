"""Routes REST de l'extension (prefixe /vertica-explorer/api)."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import Any

import tornado
from jupyter_server.base.handlers import APIHandler
from jupyter_server.utils import url_path_join

from ._version import __version__
from .auth import Authenticator, env_login
from .catalog import DEFAULT_PAGE_SIZE, Catalog
from .connections import ConnectionManager
from .errors import ExplorerError
from .execution import Executor
from .i18n import LANGUAGE_HEADER, translate
from .jobs import JobRegistry
from .limits import Limits
from .loadfile import LoadService
from .preview import PreviewService, validate_execution_id
from .sqlrun import SqlService
from .stats import StatsService

LOG = logging.getLogger("jupyterlab_vertica_explorer")

API_PREFIX = ("vertica-explorer", "api")
SETTINGS_KEY = "vertica_explorer"

# Valeurs par defaut de schema/plugin.json (le serveur applique ses propres plafonds).
TEST_TIMEOUT_SECONDS = 30


class ExplorerState:
    """Services partages, stockes dans ``web_app.settings``."""

    def __init__(
        self,
        manager: ConnectionManager | None = None,
        limits: Limits | None = None,
        authenticator: Authenticator | None = None,
    ) -> None:
        self.manager = manager or ConnectionManager()
        self.authenticator = authenticator or Authenticator(_vertica_connect)
        self.executor = Executor(self.manager)
        self.catalog = Catalog(self.executor)
        self.limits = limits or Limits.from_env()
        self.preview = PreviewService(self.catalog, self.executor, self.limits)
        self.stats = StatsService(self.catalog, self.executor, self.limits)
        self.sql = SqlService(self.executor, self.stats, self.limits)
        self.load = LoadService(self.executor, self.limits)
        self.jobs = JobRegistry()


class ExplorerHandler(APIHandler):
    """Base : reponses JSON et erreurs au format commun."""

    @property
    def state(self) -> ExplorerState:
        state: ExplorerState = self.settings[SETTINGS_KEY]
        return state

    @property
    def language(self) -> str | None:
        """Langue demandee par le navigateur (``en`` ou ``fr``), ou ``None``."""
        return self.request.headers.get(LANGUAGE_HEADER)

    def write_error(self, status_code: int, **kwargs: Any) -> None:
        exc = kwargs.get("exc_info", (None, None, None))[1]
        if isinstance(exc, ExplorerError):
            self.set_status(exc.status)
            body = exc.to_dict()
            body["message"] = translate(body["message"], self.language)
            self.finish(json.dumps(body))
            return
        super().write_error(status_code, **kwargs)

    def log_exception(self, typ: Any, value: Any, tb: Any) -> None:
        """Une erreur applicative est un cas normal (ex. ticket Kerberos absent au premier
        lancement : la fenetre de connexion s'ouvre) : une ligne, sans trace ni detail technique.
        Les autres exceptions gardent la trace complete de Tornado."""
        if isinstance(value, ExplorerError):
            level = logging.INFO if value.code == "AUTH_FAILED" else logging.WARNING
            LOG.log(level, "%s : %s", self._request_summary(), value.code)
            return
        super().log_exception(typ, value, tb)


class LongRunHandler(ExplorerHandler):
    """POST d'une execution longue (apercu, statistiques, SQL), synchrone ou en arriere-plan.

    Avec ``"async": true`` dans le corps, la reponse est immediate (202, ``executionId``) et le
    resultat se lit par ``GET /executions/<id>`` (lot 18, D-87) : aucune connexion HTTP ne reste
    ouverte pendant l'execution, ce qui evite la coupure par les proxys.
    """

    @tornado.web.authenticated
    async def post(self) -> None:
        await self.run(_json_body(self))

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @staticmethod
    def render_result(result: dict[str, Any], language: str | None = None) -> dict[str, Any]:
        return result

    async def run(self, body: dict[str, Any]) -> None:
        if body.get("async") is True:
            job_id = body.get("executionId")
            if not isinstance(job_id, str):
                raise ExplorerError("INVALID_REQUEST", "executionId requis en mode asynchrone.", "")
            validate_execution_id(job_id)
            self.state.jobs.start(job_id, lambda: self.compute(body), self.render_result)
            self.set_status(202)
            self.finish(json.dumps({"executionId": job_id, "status": "running"}))
            return
        result = await self.compute(body)
        self.finish(json.dumps(self.render_result(result, self.language)))


class HealthHandler(ExplorerHandler):
    # Le decorateur est obligatoire sur chaque verbe : 403 si non authentifie.
    @tornado.web.authenticated
    def get(self) -> None:
        limits = self.state.limits
        body = {
            "status": "ok",
            "version": __version__,
            # Plafonds du serveur : le navigateur les affiche et ne peut pas les depasser (lot 29).
            "limits": {
                "previewMaxRows": limits.preview_max_rows,
                "sqlMaxRows": limits.sql_max_rows,
                "statsMaxSampleRows": limits.stats_max_sample_rows,
                "loadMaxBytes": limits.load_max_bytes,
            },
        }
        self.finish(json.dumps(body))


def _schema_object_args(handler: ExplorerHandler) -> tuple[str, str]:
    schema = handler.get_query_argument("schema", "")
    obj = handler.get_query_argument("object", "")
    if not schema or not obj:
        raise ExplorerError("INVALID_REQUEST", "Paramètres schema et object requis.", "")
    return schema, obj


def _int_arg(handler: ExplorerHandler, name: str, default: int) -> int:
    raw = handler.get_query_argument(name, "")
    if raw == "":
        return default
    try:
        return int(raw)
    except ValueError:
        raise ExplorerError("INVALID_REQUEST", f"Paramètre {name} invalide : {raw}", "") from None


def _connection_arg(handler: ExplorerHandler) -> str:
    name = handler.get_query_argument("connection", "")
    if not name:
        raise ExplorerError("INVALID_REQUEST", "Paramètre connection manquant.", "")
    return name


def _bool_arg(handler: ExplorerHandler, name: str) -> bool:
    return handler.get_query_argument(name, "false").lower() in ("1", "true", "yes")


class SchemasHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def get(self) -> None:
        result = await self.state.catalog.schemas(
            _connection_arg(self), include_system=_bool_arg(self, "includeSystem")
        )
        self.finish(json.dumps(result))


class ObjectsHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def get(self, schema: str) -> None:
        result = await self.state.catalog.objects(
            _connection_arg(self),
            schema,
            kind=self.get_query_argument("kind", "all"),  # type: ignore[arg-type]
            q=self.get_query_argument("q", ""),
            offset=_int_arg(self, "offset", 0),
            limit=_int_arg(self, "limit", DEFAULT_PAGE_SIZE),
        )
        self.finish(json.dumps(result))


class ColumnsHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def get(self, schema: str, name: str) -> None:
        result = await self.state.catalog.columns(_connection_arg(self), schema, name)
        self.finish(json.dumps(result))


def _string_field(body: dict[str, Any], key: str) -> str:
    value = body.get(key)
    if not isinstance(value, str) or value == "":
        raise ExplorerError("INVALID_REQUEST", f"Champ {key} manquant ou invalide.", "")
    return value


class ObjectInfoHandler(ExplorerHandler):
    """GET /objects/info : type et date de creation d'un objet (EXG-L2-11)."""

    @tornado.web.authenticated
    async def get(self) -> None:
        schema, obj = _schema_object_args(self)
        result = await self.state.catalog.object_info(_connection_arg(self), schema, obj)
        self.finish(json.dumps(result))


class ViewDefinitionHandler(ExplorerHandler):
    """GET /objects/definition : requete qui definit une vue (D-137)."""

    @tornado.web.authenticated
    async def get(self) -> None:
        schema, obj = _schema_object_args(self)
        result = await self.state.catalog.view_definition(_connection_arg(self), schema, obj)
        self.finish(json.dumps(result))


class ColumnSearchHandler(ExplorerHandler):
    """GET /columns/search : colonnes dont le nom contient `q` (tables et vues, EXG-L2-09)."""

    @tornado.web.authenticated
    async def get(self) -> None:
        schema = self.get_query_argument("schema", "") or None
        result = await self.state.catalog.search_columns(
            _connection_arg(self),
            self.get_query_argument("q", ""),
            limit=_int_arg(self, "limit", 200),
            schema=schema,
            include_system=_bool_arg(self, "includeSystem"),
        )
        self.finish(json.dumps(result))


class SelectSqlHandler(ExplorerHandler):
    """POST /sql/select : genere un SELECT (aucun SQL libre n'est accepte, RT-02)."""

    @tornado.web.authenticated
    async def post(self) -> None:
        try:
            body = json.loads(self.request.body or b"{}")
        except ValueError:
            raise ExplorerError("INVALID_REQUEST", "Corps JSON invalide.", "") from None
        if not isinstance(body, dict):
            raise ExplorerError("INVALID_REQUEST", "Le corps doit être un objet JSON.", "")
        columns = body.get("columns", [])
        if not isinstance(columns, list) or not all(isinstance(c, str) for c in columns):
            raise ExplorerError("INVALID_REQUEST", "columns doit être une liste de chaînes.", "")
        result = await self.state.catalog.select_sql(
            _string_field(body, "connection"),
            _string_field(body, "schema"),
            _string_field(body, "object"),
            columns,
            body.get("limit"),
        )
        self.finish(json.dumps(result))


class PreviewHandler(LongRunHandler):
    """POST /preview : apercu borne et annulable (aucun SQL du navigateur, RT-02)."""

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self.state.preview.preview(
            _string_field(body, "connection"),
            _string_field(body, "schema"),
            _string_field(body, "object"),
            body.get("rows", self.state.limits.preview_default_rows),
            offset=body.get("offset"),
            timeout_seconds=body.get("timeoutSeconds"),
            execution_id=body.get("executionId"),
        )


class StatsHandler(LongRunHandler):
    """POST /stats : statistiques par colonne, echantillon ou table complete (confirmee)."""

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        columns = body.get("columns", [])
        if not isinstance(columns, list) or not all(isinstance(c, str) for c in columns):
            raise ExplorerError("INVALID_REQUEST", "columns doit être une liste de chaînes.", "")
        return await self.state.stats.compute(
            _string_field(body, "connection"),
            _string_field(body, "schema"),
            _string_field(body, "object"),
            columns=columns,
            mode=body.get("mode", "sample"),
            sample_rows=body.get("sampleRows"),
            confirm=body.get("confirm", False),
            timeout_seconds=body.get("timeoutSeconds"),
            execution_id=body.get("executionId"),
        )


def _json_body(handler: ExplorerHandler) -> dict[str, Any]:
    try:
        body = json.loads(handler.request.body or b"{}")
    except ValueError:
        raise ExplorerError("INVALID_REQUEST", "Corps JSON invalide.", "") from None
    if not isinstance(body, dict):
        raise ExplorerError("INVALID_REQUEST", "Le corps doit être un objet JSON.", "")
    return body


class SqlRunHandler(LongRunHandler):
    """POST /sql/run : requete saisie par l'utilisateur (lot 8, exception RT-02)."""

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self.state.sql.run(
            _string_field(body, "connection"),
            body.get("sql"),
            rows=body.get("rows"),
            timeout_seconds=body.get("timeoutSeconds"),
            execution_id=body.get("executionId"),
            confirm_write=body.get("confirmWrite", False),
        )

    @staticmethod
    def render_result(result: dict[str, Any], language: str | None = None) -> dict[str, Any]:
        if result.get("message"):
            result = {**result, "message": translate(result["message"], language)}
        return result


def _local_file(handler: ExplorerHandler, body: dict[str, Any]) -> tuple[str, str]:
    """Chemin disque d'un fichier choisi dans le navigateur (chemin relatif a la racine de Jupyter).

    Refuse ce qui sort de la racine (y compris par lien symbolique) et les fichiers masques.
    """
    path = body.get("path")
    if not isinstance(path, str) or path.strip("/") == "":
        raise ExplorerError("INVALID_REQUEST", "Champ path manquant ou invalide.", "")
    manager = handler.contents_manager
    resolve = getattr(manager, "_get_os_path", None)
    root = getattr(manager, "root_dir", None)
    if resolve is None or not isinstance(root, str):
        raise ExplorerError(
            "INVALID_REQUEST", "Jupyter ne donne pas accès aux fichiers du disque local.", ""
        )
    api_path = path.strip("/")
    try:
        os_path = resolve(api_path)
    except Exception:
        raise ExplorerError("INVALID_REQUEST", "Chemin de fichier refusé.", "") from None
    real_root = os.path.realpath(root)
    inside = os.path.realpath(os_path).startswith(real_root + os.sep)
    # Fichiers masques : un element du chemin commence par un point (``is_hidden`` est asynchrone).
    hidden = not getattr(manager, "allow_hidden", False) and any(
        part.startswith(".") for part in api_path.split("/")
    )
    if not inside or hidden:
        raise ExplorerError("INVALID_REQUEST", "Chemin de fichier refusé.", "")
    return os_path, os.path.basename(os_path)


class LoadAnalyzeHandler(ExplorerHandler):
    """POST /load/analyze : apercu, delimiteur et types proposes d'un fichier local (lot 31)."""

    @tornado.web.authenticated
    async def post(self) -> None:
        body = _json_body(self)
        os_path, name = _local_file(self, body)
        self.finish(json.dumps(self.state.load.analyze(os_path, name, body)))


class LoadHandler(LongRunHandler):
    """POST /load : charge un fichier local dans Vertica par COPY (lot 31, exception RT-02)."""

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        os_path, name = _local_file(self, body)
        return await self.state.load.load(_string_field(body, "connection"), os_path, name, body)


class SqlStatsHandler(LongRunHandler):
    """POST /sql/stats : statistiques du resultat d'une lecture (table derivee)."""

    async def compute(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self.state.sql.stats(
            _string_field(body, "connection"),
            body.get("sql"),
            mode=body.get("mode", "sample"),
            sample_rows=body.get("sampleRows"),
            confirm=body.get("confirm", False),
            timeout_seconds=body.get("timeoutSeconds"),
            execution_id=body.get("executionId"),
        )


class StatsEstimateHandler(ExplorerHandler):
    """GET /stats/estimate : taille estimee de la table (null si indisponible)."""

    @tornado.web.authenticated
    async def get(self) -> None:
        schema, obj = _schema_object_args(self)
        result = await self.state.stats.estimate_rows(_connection_arg(self), schema, obj)
        self.finish(json.dumps(result))


class SearchHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def get(self) -> None:
        result = await self.state.catalog.search(
            _connection_arg(self),
            self.get_query_argument("q", ""),
            limit=_int_arg(self, "limit", 100),
            include_system=_bool_arg(self, "includeSystem"),
        )
        self.finish(json.dumps(result))


class ConnectionsHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def get(self) -> None:
        loop = asyncio.get_running_loop()
        names = await loop.run_in_executor(
            self.state.manager.pool, self.state.manager.list_connections
        )
        self.finish(json.dumps({"connections": names}))


def _vertica_connect(options: dict[str, Any]) -> Any:
    import vertica_python

    from .connection_file import quiet_notices

    return quiet_notices(vertica_python.connect(**options))


class AuthInfoHandler(ExplorerHandler):
    """GET /connections/<nom>/auth-info?login=... : etat de l'authentification, sans secret."""

    @tornado.web.authenticated
    async def get(self, name: str) -> None:
        from .connection_file import read_dsn

        login = self.get_query_argument("login", "").strip() or None
        loop = asyncio.get_running_loop()

        def work() -> dict[str, Any]:
            if name not in self.state.manager.list_connections():
                raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
            return self.state.authenticator.info(read_dsn(name), login or env_login())

        info = await loop.run_in_executor(self.state.manager.pool, work)
        self.finish(json.dumps(info))


class KerberosTicketHandler(ExplorerHandler):
    """GET /connections/<nom>/kerberos-ticket : etat du ticket Kerberos, sans secret (lot 22).

    Leger (ni sonde ni connexion) : l'interface l'interroge a intervalle regulier ; un ticket qui
    approche de son terme est renouvele par ``kinit -R`` (sans mot de passe).
    """

    @tornado.web.authenticated
    async def get(self, name: str) -> None:
        login = self.get_query_argument("login", "").strip() or None
        loop = asyncio.get_running_loop()

        def work() -> dict[str, Any]:
            if name not in self.state.manager.list_connections():
                raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
            remembered = self.state.manager.remembered_login(name)
            return self.state.authenticator.ticket(login or remembered or env_login())

        status = await loop.run_in_executor(self.state.manager.pool, work)
        self.finish(json.dumps(status))


class AuthenticateHandler(ExplorerHandler):
    """POST /connections/<nom>/authenticate : login et mot de passe, une seule fois (lot 14).

    Le mot de passe n'est ni journalise, ni stocke, ni renvoye ; la reponse donne la methode.
    """

    @tornado.web.authenticated
    async def post(self, name: str) -> None:
        from .connection_file import read_dsn

        body = _json_body(self)
        login = str(body.get("login", "")).strip()
        password = body.get("password", "")
        write = bool(body.get("write", False))
        if not login or not isinstance(password, str) or password == "":
            raise ExplorerError("INVALID_REQUEST", "Login et mot de passe requis.", "")
        manager = self.state.manager
        loop = asyncio.get_running_loop()

        def work() -> str:
            if name not in manager.list_connections():
                raise ExplorerError("CONNECTION_NOT_FOUND", f"Connexion inconnue : {name}", "")
            outcome = self.state.authenticator.authenticate(read_dsn(name), login, password)
            try:
                manager.adopt_session(name, outcome.connection, write=write)
                manager.remember_auth(name, login, outcome.method.value)
                if not write and outcome.reconnect is not None:
                    # Session du catalogue (D-73) : ouverte ici, le mot de passe n'étant pas gardé.
                    try:
                        manager.adopt_session(name, outcome.reconnect(), catalog=True)
                    except Exception as exc:
                        LOG.info("Session du catalogue non ouverte : %s", type(exc).__name__)
            finally:
                outcome.reconnect = None
            return str(outcome.method.value)

        try:
            method = await loop.run_in_executor(manager.pool, work)
        finally:
            password = ""
            body.clear()
        self.finish(json.dumps({"method": method, "connected": True}))


class ConnectionTestHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def post(self, name: str) -> None:
        result = await self.state.executor.execute(
            name,
            "SELECT version(), current_database(), current_user()",
            max_rows=1,
            timeout=TEST_TIMEOUT_SECONDS,
        )
        if not result.rows:
            raise ExplorerError("INTERNAL", "Réponse vide du serveur Vertica.", "")
        version, database, user = (str(v) for v in result.rows[0])
        self.finish(json.dumps({"version": version, "database": database, "user": user}))


class CatalogStatusHandler(ExplorerHandler):
    """GET /connections/<nom>/catalog[?size=true] : etat du cache (P-12), sans rien charger."""

    @tornado.web.authenticated
    async def get(self, name: str) -> None:
        with_size = _bool_arg(self, "size")  # estimation de la memoire, a la demande (lot 19)
        self.finish(json.dumps(self.state.catalog.status(name, with_size=with_size)))


class CatalogRefreshHandler(ExplorerHandler):
    """POST /connections/<nom>/catalog/refresh : relit le catalogue a la demande (P-12)."""

    @tornado.web.authenticated
    async def post(self, name: str) -> None:
        self.finish(json.dumps(await self.state.catalog.refresh(name)))


class CatalogSchemaRefreshHandler(ExplorerHandler):
    """POST /connections/<nom>/schemas/<schema>/catalog/refresh : actualise un schema (P-12)."""

    @tornado.web.authenticated
    async def post(self, name: str, schema: str) -> None:
        self.finish(json.dumps(await self.state.catalog.refresh_schema(name, schema)))


class ConnectionCloseHandler(ExplorerHandler):
    @tornado.web.authenticated
    async def post(self, name: str) -> None:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(self.state.manager.pool, self.state.manager.close, name)
        self.finish(json.dumps({"closed": True}))


class ExecutionStatusHandler(ExplorerHandler):
    """GET /executions/<id> : etat d'une execution lancee avec ``async`` (lot 18, D-87)."""

    @tornado.web.authenticated
    def get(self, execution_id: str) -> None:
        state = self.state.jobs.get(execution_id, self.language)
        if state is None:
            raise ExplorerError("OBJECT_NOT_FOUND", "Exécution inconnue ou déjà terminée.", "")
        self.finish(json.dumps(state))


class ExecutionCancelHandler(ExplorerHandler):
    @tornado.web.authenticated
    def post(self, execution_id: str) -> None:
        if not self.state.executor.cancel(execution_id):
            raise ExplorerError("OBJECT_NOT_FOUND", "Exécution inconnue ou déjà terminée.", "")
        self.finish(json.dumps({"cancelled": True}))


def setup_route_handlers(web_app: Any, state: ExplorerState | None = None) -> ExplorerState:
    state = state or ExplorerState()
    web_app.settings[SETTINGS_KEY] = state
    base_url = web_app.settings["base_url"]

    def route(*parts: str) -> str:
        return url_path_join(base_url, *API_PREFIX, *parts)

    handlers = [
        (route("health"), HealthHandler),
        (route("connections"), ConnectionsHandler),
        (route("connections", "([^/]+)", "auth-info"), AuthInfoHandler),
        (route("connections", "([^/]+)", "authenticate"), AuthenticateHandler),
        (route("connections", "([^/]+)", "kerberos-ticket"), KerberosTicketHandler),
        (route("connections", "([^/]+)", "test"), ConnectionTestHandler),
        (route("connections", "([^/]+)", "close"), ConnectionCloseHandler),
        (route("connections", "([^/]+)", "catalog"), CatalogStatusHandler),
        (route("connections", "([^/]+)", "catalog", "refresh"), CatalogRefreshHandler),
        (
            route("connections", "([^/]+)", "schemas", "([^/]+)", "catalog", "refresh"),
            CatalogSchemaRefreshHandler,
        ),
        (route("executions", "([^/]+)", "cancel"), ExecutionCancelHandler),
        (route("executions", "([^/]+)"), ExecutionStatusHandler),
        (route("schemas"), SchemasHandler),
        (route("schemas", "([^/]+)", "objects"), ObjectsHandler),
        (route("schemas", "([^/]+)", "objects", "([^/]+)", "columns"), ColumnsHandler),
        (route("search"), SearchHandler),
        (route("columns", "search"), ColumnSearchHandler),
        (route("objects", "info"), ObjectInfoHandler),
        (route("objects", "definition"), ViewDefinitionHandler),
        (route("sql", "select"), SelectSqlHandler),
        (route("preview"), PreviewHandler),
        (route("stats"), StatsHandler),
        (route("stats", "estimate"), StatsEstimateHandler),
        (route("sql", "run"), SqlRunHandler),
        (route("load", "analyze"), LoadAnalyzeHandler),
        (route("load"), LoadHandler),
        (route("sql", "stats"), SqlStatsHandler),
    ]
    web_app.add_handlers(".*$", handlers)
    return state
