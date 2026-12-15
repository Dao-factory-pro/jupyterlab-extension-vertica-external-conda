"""Fichier de connexions au format VerticaPy, lu en lecture seule (lot 1, D-48).

Le format et les conversions reprennent ``verticapy.connection`` (``get_connection_file``,
``get_confparser``, ``available_connections``, ``read_dsn``, ``vertica_connection``) sans en
dependre : un fichier ecrit par VerticaPy (``new_connection``) fonctionne tel quel. Differences
voulues :
- le fichier et son dossier ne sont jamais crees ni modifies ;
- ``backup_server_node`` est lu par ``ast.literal_eval`` (jamais ``exec``) ;
- le ``session_label`` est celui de l'extension ;
- aucun rafraichissement OAuth (comme ``vertica_connection`` de VerticaPy).

Ce module est le seul a connaitre l'emplacement du fichier (CA-L1-02). Il ne journalise ni ne
renvoie jamais une valeur du fichier : seuls les noms de sections, d'options et de variables
d'environnement peuvent apparaitre dans une erreur.
"""

from __future__ import annotations

import ast
import logging
import os
import stat
from configparser import ConfigParser
from typing import Any

from ._version import __version__

LOG = logging.getLogger("jupyterlab_vertica_explorer")

ENV_VARIABLE = "VERTICAPY_CONNECTION"
AUTO_CONNECTION = "VERTICAPY_AUTO_CONNECTION"
SESSION_LABEL = f"jupyterlab-vertica-explorer-{__version__}"

_RESTRICTED_LOCATIONS = (
    "/etc",
    "/usr",
    "/bin",
    "/sbin",
    "/var",
    "/dev",
    "/root",
    "C:\\Windows",
    "C:\\Program Files",
)
_TRUE = ("true", "t", "yes", "y")
_BOOLEAN_OPTIONS = (
    "ssl",
    "autocommit",
    "use_prepared_statements",
    "connection_load_balance",
    "disable_copy_local",
)


class ConnectionConfigError(ValueError):
    """Fichier ou section inutilisable ; le message ne contient aucune valeur secrete."""


def validate_path(path: str) -> str:
    """Refuse un chemin de variable d'environnement dangereux (comme VerticaPy, sans l'ecriture)."""
    if any(path.startswith(location) for location in _RESTRICTED_LOCATIONS):
        raise ConnectionConfigError(f"Fichier de connexions refusé : emplacement système ({path}).")
    if os.path.islink(path):
        raise ConnectionConfigError(f"Fichier de connexions refusé : lien symbolique ({path}).")
    if ".." in path.replace("\\", "/").split("/"):  # chemin brut : normpath masquerait les ".."
        raise ConnectionConfigError(f"Fichier de connexions refusé : remontée de dossier ({path}).")
    return path


def get_connection_file() -> str:
    """Chemin du fichier de connexions ; ne cree rien."""
    custom = os.environ.get(ENV_VARIABLE)
    if custom and os.path.exists(custom):
        return validate_path(custom)
    return os.path.join(os.path.expanduser("~"), ".vertica", "connections.verticapy")


def get_confparser(path: str | None = None) -> ConfigParser:
    """Analyse le fichier ; un fichier absent donne un analyseur vide."""
    path = path or get_connection_file()
    parser = ConfigParser()
    parser.optionxform = str  # type: ignore[assignment,method-assign]  # noms d'options sensibles a la casse
    if os.path.isfile(path):
        _warn_if_shared(path)
        try:
            parser.read(path, encoding="utf-8")
        except Exception as exc:
            # Le message d'analyse peut citer une ligne du fichier : on ne garde que le type.
            raise ConnectionConfigError(
                f"Fichier de connexions illisible ({type(exc).__name__}) : {os.path.basename(path)}"
            ) from None
    return parser


def _warn_if_shared(path: str) -> None:
    try:
        mode = os.stat(path).st_mode
    except OSError:
        return
    if mode & (stat.S_IRWXG | stat.S_IRWXO):
        LOG.warning(
            "Le fichier de connexions %s est accessible à d'autres utilisateurs "
            "(chmod 600 conseillé).",
            os.path.basename(path),
        )


def available_connections(path: str | None = None) -> list[str]:
    """Noms des connexions (sections), sans la connexion automatique de VerticaPy."""
    parser = get_confparser(path)
    if parser.has_section(AUTO_CONNECTION):
        parser.remove_section(AUTO_CONNECTION)
    return parser.sections()


def _nodes(value: str) -> list[Any]:
    """``backup_server_node`` : liste litterale, sinon valeurs separees par des virgules."""
    try:
        parsed = ast.literal_eval(value)
    except (ValueError, SyntaxError):
        parsed = None
    if isinstance(parsed, list | tuple):
        return list(parsed)
    return [part.strip() for part in value.split(",") if part.strip()]


def read_dsn(section: str, path: str | None = None) -> dict[str, Any]:
    """Parametres de ``vertica_python.connect`` pour ``section`` (conversions de VerticaPy)."""
    parser = get_confparser(path)
    if not parser.has_section(section):
        raise ConnectionConfigError(
            f"La section « {section} » n'existe pas dans le fichier de connexions."
        )
    options = parser.items(section)
    conn_info: dict[str, Any] = {
        "port": 5433,
        "user": "dbadmin",
        "session_label": SESSION_LABEL,
        "unicode_error": "ignore",
    }
    env = False
    for name, value in options:
        if name.lower().startswith("env"):
            env = value.lower() in _TRUE
            break
    for raw_name, value in options:
        name = raw_name.lower()
        if name in ("pwd", "password", "uid", "user") and env:
            target = "password" if name == "pwd" else "user" if name == "uid" else name
            if os.getenv(value) is None:
                raise ConnectionConfigError(
                    f"La variable d'environnement « {value} » (option « {target} » de la connexion "
                    f"« {section} ») n'existe pas alors que l'option « env » est activée."
                )
            conn_info[target] = os.getenv(value)
        elif name in ("servername", "server"):
            conn_info["host"] = value
        elif name == "uid":
            conn_info["user"] = value
        elif name in ("port", "connection_timeout") and value.isnumeric():
            conn_info[name] = int(value)
        elif name == "pwd":
            conn_info["password"] = value
        elif name == "backup_server_node":
            conn_info["backup_server_node"] = _nodes(value)
        elif name == "kerberosservicename":
            conn_info["kerberos_service_name"] = value
        elif name == "kerberoshostname":
            conn_info["kerberos_host_name"] = value
        elif "vp_test_" in name:
            conn_info[name[8:]] = value
        elif name in _BOOLEAN_OPTIONS:
            conn_info[name] = value.lower() in _TRUE
        elif name == "oauth_config":
            try:
                conn_info[name] = ast.literal_eval(value)
            except (ValueError, SyntaxError):
                raise ConnectionConfigError(
                    f"L'option « oauth_config » de la connexion « {section} » "
                    "n'est pas un littéral valide."
                ) from None
        elif not name.startswith("env"):
            conn_info[name] = value
    return conn_info


def quiet_notices(connection: Any) -> Any:
    """Les avis du serveur (ex. 3791, vue sur une table absente) vont au journal de debogage.

    Sans gestionnaire, le pilote les emet deux fois, par ``warnings.warn`` et par son journal
    (``connection.py``), a chaque requete sur le catalogue : le journal de Jupyter en est noye.
    """

    def handler(message: Any) -> None:
        LOG.debug("Avis Vertica %s : %s", getattr(message, "error_code", "?"), message.message)

    connection.notice_handler = handler
    return connection


def vertica_connection(section: str, path: str | None = None) -> Any:
    """Ouvre une connexion ``vertica_python`` pour ``section``."""
    import vertica_python

    return quiet_notices(vertica_python.connect(**read_dsn(section, path)))


__all__ = [
    "AUTO_CONNECTION",
    "ENV_VARIABLE",
    "ConnectionConfigError",
    "available_connections",
    "get_confparser",
    "get_connection_file",
    "read_dsn",
    "validate_path",
    "vertica_connection",
]
