"""Authentification Kerberos et LDAP (lot 14, D-64).

Le mot de passe n'existe que dans les arguments des fonctions de ce module, le temps d'un appel :
jamais stocke, jamais journalise, jamais renvoye, jamais dans un message d'erreur (EXG-L14-12).
``kinit`` le recoit par l'entree standard, jamais en argument ni dans l'environnement.
"""

from __future__ import annotations

import configparser
import contextlib
import importlib.util
import logging
import os
import re
import subprocess
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from .errors import ExplorerError
from .secrets_filter import sanitize

LOG = logging.getLogger("jupyterlab_vertica_explorer")

#: Variables d'environnement (D-64) : login Kerberos, domaine par defaut, fichier de configuration.
ENV_LOGIN = "kerberos_user_name"
ENV_REALM = "KERBEROS_DEFAULT_REALM"
ENV_KRB5_CONFIG = "KRB5_CONFIG"
DEFAULT_KRB5_CONFIG = "/etc/krb5.conf"
PROBE_TIMEOUT_SECONDS = 5.0
KINIT_TIMEOUT_SECONDS = 15.0


def _env_float(name: str, default: float) -> float:
    try:
        value = float(os.environ.get(name, ""))
    except ValueError:
        return default
    return value if value > 0 else default


def probe_timeout() -> float:
    return _env_float("VEXP_AUTH_PROBE_TIMEOUT_SECONDS", PROBE_TIMEOUT_SECONDS)


def kinit_timeout() -> float:
    return _env_float("VEXP_KINIT_TIMEOUT_SECONDS", KINIT_TIMEOUT_SECONDS)


# -- negociation ------------------------------------------------------------------------------
class ProbeResult(StrEnum):
    """Premiere demande d'authentification de Vertica (EXG-L14-03)."""

    NONE = "none"
    LDAP = "password"  # clair, MD5 ou SHA-512 : LDAP est indiscernable d'un mot de passe
    KERBEROS = "kerberos"
    OAUTH = "oauth"
    UNKNOWN = "unknown"


# Codes de la demande d'authentification (vertica_python.messages.Authentication).
_OK, _GSS, _OAUTH = 0, 7, 12
_PASSWORD_CODES = {3, 5, 65536, 65536 + 5, 65536 + 512}


def classify_code(code: int) -> ProbeResult:
    if code == _OK:
        return ProbeResult.NONE
    if code in (_GSS, 8, 2):
        return ProbeResult.KERBEROS
    if code == _OAUTH:
        return ProbeResult.OAUTH
    if code in _PASSWORD_CODES:
        return ProbeResult.LDAP
    return ProbeResult.UNKNOWN


class _FirstAuthRead(Exception):
    """Interrompt le demarrage une fois la premiere demande d'authentification lue."""

    def __init__(self, code: int | None) -> None:
        super().__init__(code)
        self.code = code


def _probe_connection_class() -> Any:
    """Sous-classe de ``vertica_python`` arretee apres la premiere demande d'authentification."""
    from vertica_python.vertica import connection as vconn
    from vertica_python.vertica import messages

    class ProbeConnection(vconn.Connection):  # type: ignore[misc]
        def startup_connection(self) -> None:
            self.write(
                messages.Startup(
                    self.options["user"],
                    self.options["database"],
                    self.options["session_label"],
                    vconn.DEFAULT_USER if vconn.DEFAULT_USER else "",
                    self.options["autocommit"],
                    self.options["binary_transfer"],
                    self.options["request_complex_types"],
                    self.options["oauth_access_token"],
                    self.options["workload"],
                    "",
                )
            )
            message = self.read_message()
            code = int(message.code) if isinstance(message, messages.Authentication) else None
            with contextlib.suppress(Exception):  # fermeture au mieux
                self.close_socket()
            raise _FirstAuthRead(code)

    return ProbeConnection


def probe(
    conn_info: dict[str, Any],
    login: str,
    timeout: float | None = None,
    connection_class: Callable[[], Any] = _probe_connection_class,
) -> ProbeResult:
    """Demande a Vertica quelle authentification il exige pour ``login`` (sans mot de passe).

    Au moindre ecart (version de vertica-python, reseau, reponse inattendue) : ``UNKNOWN``.
    """
    timeout = probe_timeout() if timeout is None else timeout
    options = {
        k: v
        for k, v in conn_info.items()
        if k
        not in ("password", "oauth_access_token", "kerberos_service_name", "kerberos_host_name")
    }
    options["user"] = login
    options["connection_timeout"] = timeout
    try:
        connection_class()(options)
    except _FirstAuthRead as read:
        return classify_code(read.code) if read.code is not None else ProbeResult.UNKNOWN
    except Exception as exc:
        LOG.debug(
            "Sonde d'authentification en echec : %s", sanitize(f"{type(exc).__name__}: {exc}")
        )
    return ProbeResult.UNKNOWN


# -- ordre des methodes -------------------------------------------------------------------------
class Method(StrEnum):
    KERBEROS = "kerberos"
    LDAP = "password"  # LDAP ou mot de passe interne : Vertica applique la methode configuree


def methods_for(result: ProbeResult) -> list[Method]:
    """Methodes a essayer, dans l'ordre (EXG-L14-04) ; vide si aucune n'a de sens."""
    if result is ProbeResult.KERBEROS:
        return [Method.KERBEROS]
    if result is ProbeResult.LDAP:
        return [Method.LDAP]
    if result in (ProbeResult.NONE, ProbeResult.OAUTH):
        return []
    return [Method.KERBEROS, Method.LDAP]


# -- Kerberos -----------------------------------------------------------------------------------
def env_login(environ: Mapping[str, str] | None = None) -> str | None:
    """Login lu dans la variable d'environnement Kerberos, s'il est non vide (EXG-L14-02)."""
    value = (environ if environ is not None else os.environ).get(ENV_LOGIN, "").strip()
    return value or None


def krb5_config_path(environ: Mapping[str, str] | None = None) -> str | None:
    """Fichier de configuration Kerberos s'il existe et est lisible, sinon ``None`` (EXG-L14-05)."""
    env = environ if environ is not None else os.environ
    path = env.get(ENV_KRB5_CONFIG) or DEFAULT_KRB5_CONFIG
    return path if os.path.isfile(path) and os.access(path, os.R_OK) else None


def kerberos_module_available() -> bool:
    return importlib.util.find_spec("kerberos") is not None


def kerberos_unavailable_reason(environ: Mapping[str, str] | None = None) -> str | None:
    """Raison pour laquelle Kerberos est inutilisable, ou ``None`` s'il est disponible."""
    if krb5_config_path(environ) is None:
        return "no_config"
    if not kerberos_module_available():
        return "no_module"
    return None


def default_realm(environ: Mapping[str, str] | None = None) -> str | None:
    """Domaine par defaut : variable d'environnement, sinon ``default_realm`` de krb5.conf."""
    env = environ if environ is not None else os.environ
    value = env.get(ENV_REALM, "").strip()
    if value:
        return value
    path = krb5_config_path(env)
    if path is None:
        return None
    try:
        parser = configparser.ConfigParser(strict=False, interpolation=None, allow_no_value=True)
        with open(path, encoding="utf-8") as handle:
            # krb5.conf a des blocs `{ }` que configparser ne lit pas : on garde [libdefaults].
            text = handle.read()
        section = re.search(r"\[libdefaults\](.*?)(?=^\[|\Z)", text, re.S | re.M)
        if section is None:
            return None
        parser.read_string("[libdefaults]\n" + re.sub(r"[{}]", "", section.group(1)))
        realm = parser.get("libdefaults", "default_realm", fallback="") or ""
        return realm.strip() or None
    except (OSError, configparser.Error):
        return None


def build_principal(login: str, realm: str | None) -> str:
    """``login@DOMAINE`` ; un login qui contient deja ``@`` est utilise tel quel (EXG-L14-06)."""
    if "@" in login or not realm:
        return login
    return f"{login}@{realm}"


def db_user(login: str) -> str:
    """Nom d'utilisateur Vertica : le login sans domaine."""
    return login.split("@", 1)[0]


Runner = Callable[..., subprocess.CompletedProcess[str]]


def _run(args: list[str], *, input: str | None, timeout: float) -> subprocess.CompletedProcess[str]:
    env = dict(os.environ)
    env["LC_ALL"] = "C"
    return subprocess.run(
        args, input=input, capture_output=True, text=True, timeout=timeout, env=env, check=False
    )


_PRINCIPAL = re.compile(r"Default principal:\s*(\S+)")
_TGT = re.compile(r"krbtgt/\S+@\S+")
_EXPIRES = re.compile(
    r"^\s*(\d{2}/\d{2}/\d{2,4}\s+\d{2}:\d{2}:\d{2})\s+(\d{2}/\d{2}/\d{2,4}\s+\d{2}:\d{2}:\d{2})\s+(krbtgt/\S+)",
    re.M,
)


def has_valid_ticket(
    principal: str, runner: Runner = _run, now: float | None = None, timeout: float = 5.0
) -> bool:
    """Le cache contient-il un TGT non expire pour ``principal`` ? (EXG-L14-07)."""
    try:
        done = runner(["klist"], input=None, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return False
    if done.returncode != 0:
        return False
    found = _PRINCIPAL.search(done.stdout or "")
    if found is None or found.group(1).lower() != principal.lower():
        return False
    moment = time.time() if now is None else now
    for match in _EXPIRES.finditer(done.stdout or ""):
        for fmt in ("%m/%d/%y %H:%M:%S", "%m/%d/%Y %H:%M:%S"):
            try:
                expires = time.mktime(time.strptime(match.group(2).strip(), fmt))
            except ValueError:
                continue
            if expires > moment:
                return True
            break
    return False


class KinitFailure(StrEnum):
    REFUSED = "password"  # mot de passe refuse : arret, on ne passe pas a LDAP (EXG-L14-09)
    KDC = "kdc"
    CLOCK = "clock"
    PRINCIPAL = "principal"
    MISSING = "missing"
    TIMEOUT = "timeout"
    OTHER = "other"


def classify_kinit_error(stderr: str) -> KinitFailure:
    text = stderr.lower()
    if "preauthentication failed" in text or "password incorrect" in text:
        return KinitFailure.REFUSED
    if "clock skew" in text:
        return KinitFailure.CLOCK
    if "cannot contact any kdc" in text or "cannot find kdc" in text or "network" in text:
        return KinitFailure.KDC
    if "not found in kerberos database" in text or "client not found" in text:
        return KinitFailure.PRINCIPAL
    return KinitFailure.OTHER


def run_kinit(
    principal: str, password: str, runner: Runner = _run, timeout: float | None = None
) -> KinitFailure | None:
    """``kinit`` avec le mot de passe sur l'entree standard ; ``None`` si le ticket est obtenu."""
    timeout = kinit_timeout() if timeout is None else timeout
    try:
        done = runner(["kinit", principal], input=password + "\n", timeout=timeout)
    except FileNotFoundError:
        return KinitFailure.MISSING
    except subprocess.TimeoutExpired:
        return KinitFailure.TIMEOUT
    except (OSError, subprocess.SubprocessError):
        return KinitFailure.OTHER
    if done.returncode == 0:
        return None
    return classify_kinit_error(done.stderr or "")


# -- connexion ------------------------------------------------------------------------------------
def classify_connect_error(exc: BaseException) -> str:
    """``refused`` (identifiants refuses), ``unreachable`` (reseau) ou ``other``."""
    text = f"{type(exc).__name__}: {exc}".lower()
    if any(
        m in text
        for m in ("authentication failed", "invalid username or password", "ldap", "password")
    ):
        return "refused"
    if any(
        m in text
        for m in (
            "failed to establish",
            "timed out",
            "connection refused",
            "unreachable",
            "name or service",
        )
    ):
        return "unreachable"
    return "other"


@dataclass
class AuthOutcome:
    method: Method
    connection: Any
    #: Ouvre une autre connexion avec les memes options (session du catalogue, D-73). Elle garde le
    #: mot de passe en memoire : l'appelant l'utilise tout de suite puis la met a ``None``.
    reconnect: Callable[[], Any] | None = None


class Authenticator:
    """Enchaine sonde, Kerberos puis mot de passe (LDAP) pour une connexion (EXG-L14-04, 09)."""

    def __init__(
        self,
        connect: Callable[[dict[str, Any]], Any],
        runner: Runner = _run,
        probe_fn: Callable[[dict[str, Any], str], ProbeResult] = probe,
        environ: Mapping[str, str] | None = None,
    ) -> None:
        self._connect = connect
        self._runner = runner
        self._probe = probe_fn
        self._environ = environ

    def info(self, conn_info: dict[str, Any], login: str | None) -> dict[str, Any]:
        """Etat affiche dans la boite (jamais de secret) : login, Kerberos, methode, TLS."""
        reason = kerberos_unavailable_reason(self._environ)
        realm = default_realm(self._environ)
        ticket: bool | None = None
        result = ProbeResult.UNKNOWN
        if login:
            result = self._probe(conn_info, db_user(login))
            if reason is None:
                ticket = has_valid_ticket(build_principal(login, realm), self._runner)
        return {
            "login": env_login(self._environ),
            "method": result.value if login else None,
            "kerberos": {
                "available": reason is None,
                "reason": reason,
                "realm": realm,
                "ticket": ticket,
            },
            "encrypted": str(conn_info.get("tlsmode", "")).lower() not in ("", "disable"),
        }

    def authenticate(self, conn_info: dict[str, Any], login: str, password: str) -> AuthOutcome:
        """Ouvre la connexion avec la premiere methode qui reussit ; un seul essai par methode."""
        result = self._probe(conn_info, db_user(login))
        methods = methods_for(result)
        if result is ProbeResult.OAUTH:
            raise ExplorerError(
                "AUTH_UNAVAILABLE",
                "Cette connexion utilise OAuth : pas d'authentification par mot de passe.",
                "oauth",
            )
        if not methods:  # `none` : Vertica n'exige rien, l'echec initial venait d'ailleurs
            methods = [Method.LDAP]
        reasons: list[str] = []
        for method in methods:
            if method is Method.KERBEROS:
                outcome = self._try_kerberos(conn_info, login, password, reasons)
            else:
                outcome = self._try_password(conn_info, login, password, reasons)
            if outcome is not None:
                return outcome
        raise ExplorerError(
            "AUTH_UNAVAILABLE",
            "Aucune méthode d'authentification n'a abouti : "
            + ", ".join(reasons or ["inconnu"])
            + ".",
            ",".join(reasons),
        )

    def _try_kerberos(
        self, conn_info: dict[str, Any], login: str, password: str, reasons: list[str]
    ) -> AuthOutcome | None:
        reason = kerberos_unavailable_reason(self._environ)
        if reason is not None:
            reasons.append(f"kerberos:{reason}")
            return None
        principal = build_principal(login, default_realm(self._environ))
        if not has_valid_ticket(principal, self._runner):
            failure = run_kinit(principal, password, self._runner)
            if failure is KinitFailure.REFUSED:
                raise ExplorerError("AUTH_REFUSED", "Mot de passe refusé.", "kinit:password")
            if failure is not None:
                reasons.append(f"kerberos:{failure.value}")
                return None
        options = {k: v for k, v in conn_info.items() if k != "password"}
        options["user"] = db_user(login)
        options.setdefault("kerberos_service_name", "vertica")
        options.setdefault("kerberos_host_name", str(conn_info.get("host", "")))
        try:
            return AuthOutcome(
                Method.KERBEROS, self._connect(options), lambda: self._connect(options)
            )
        except Exception as exc:
            LOG.info("Connexion Kerberos refusee : %s", classify_connect_error(exc))
            reasons.append(f"kerberos:{classify_connect_error(exc)}")
            return None

    def _try_password(
        self, conn_info: dict[str, Any], login: str, password: str, reasons: list[str]
    ) -> AuthOutcome | None:
        options = {
            k: v
            for k, v in conn_info.items()
            if k not in ("kerberos_service_name", "kerberos_host_name")
        }
        options["user"] = db_user(login)
        options["password"] = password
        try:
            return AuthOutcome(Method.LDAP, self._connect(options), lambda: self._connect(options))
        except Exception as exc:
            kind = classify_connect_error(exc)
            LOG.info("Connexion par mot de passe refusee : %s", kind)
            if kind == "refused":
                raise ExplorerError("AUTH_REFUSED", "Mot de passe refusé.", "password") from None
            reasons.append(f"password:{kind}")
            return None
