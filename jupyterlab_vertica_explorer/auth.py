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
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from . import causes
from .errors import ExplorerError
from .secrets_filter import sanitize

LOG = logging.getLogger("jupyterlab_vertica_explorer")

#: Variables d'environnement (D-64) : login Kerberos, domaine par defaut, fichier de configuration.
ENV_LOGIN = "kerberos_user_name"
ENV_REALM = "KERBEROS_DEFAULT_REALM"
ENV_KRB5_CONFIG = "KRB5_CONFIG"
DEFAULT_KRB5_CONFIG = "/etc/krb5.conf"
#: Delai de kinit : meme nom que l'extension SMB (D-113) ; l'ancien nom reste lu.
ENV_KINIT_TIMEOUT = "KERBEROS_KINIT_TIMEOUT_SECONDS"
ENV_KINIT_TIMEOUT_LEGACY = "VEXP_KINIT_TIMEOUT_SECONDS"
PROBE_TIMEOUT_SECONDS = 5.0
KINIT_TIMEOUT_SECONDS = 15.0
#: Renouvellement des qu'il reste moins de 20 % de la duree de vie (seuil de l'extension SMB).
RENEWAL_THRESHOLD = 0.20
#: Sous ce seuil (secondes restantes), le ticket est signale « expire bientot ».
EXPIRING_THRESHOLD_SECONDS = 30 * 60


def _env_float(name: str, default: float) -> float:
    try:
        value = float(os.environ.get(name, ""))
    except ValueError:
        return default
    return value if value > 0 else default


def probe_timeout() -> float:
    return _env_float("VEXP_AUTH_PROBE_TIMEOUT_SECONDS", PROBE_TIMEOUT_SECONDS)


def kinit_timeout() -> float:
    legacy = _env_float(ENV_KINIT_TIMEOUT_LEGACY, KINIT_TIMEOUT_SECONDS)
    return _env_float(ENV_KINIT_TIMEOUT, legacy)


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
    """Methodes a essayer, dans l'ordre (EXG-L14-04) ; vide si aucune n'a de sens.

    Kerberos d'abord, quelle que soit la reponse de la sonde ; LDAP (mot de passe) en secours.
    """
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
        return "no_library"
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


def login_valid(login: str) -> bool:
    """Pas de « - » en tete (kinit le lirait comme une option), ni caractere de controle.

    Le login sans domaine ne doit pas etre vide non plus (``@DOMAINE``).
    """
    return (
        bool(login)
        and not login.startswith("-")
        and len(login) <= 256
        and not any(ord(c) < 32 or ord(c) == 127 for c in login)
        and bool(db_user(login))
    )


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
_DATE_FORMATS = ("%m/%d/%y %H:%M:%S", "%m/%d/%Y %H:%M:%S")


def _parse_date(text: str) -> float | None:
    for fmt in _DATE_FORMATS:
        try:
            return time.mktime(time.strptime(text.strip(), fmt))
        except ValueError:
            continue
    return None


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
        expires = _parse_date(match.group(2))
        if expires is not None and expires > moment:
            return True
    return False


def current_ticket(runner: Runner = _run, timeout: float = 5.0) -> dict[str, Any] | None:
    """Principal, debut et fin du premier TGT lus par ``klist`` ; ``None`` sans ticket."""
    try:
        done = runner(["klist"], input=None, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return None
    if done.returncode != 0:
        return None
    out = done.stdout or ""
    name, dates = _PRINCIPAL.search(out), _EXPIRES.search(out)
    if name is None or dates is None:
        return None
    start, end = _parse_date(dates.group(1)), _parse_date(dates.group(2))
    if start is None or end is None:
        return None
    return {"principal": name.group(1), "start": start, "end": end}


_renewal_lock = threading.Lock()
_renewal_failed = False


def renewal_failed() -> bool:
    """Vrai tant que le dernier renouvellement a echoue (il faut se reconnecter)."""
    with _renewal_lock:
        return _renewal_failed


def _set_renewal_failed(value: bool) -> None:
    global _renewal_failed
    with _renewal_lock:
        _renewal_failed = value


def renew_if_needed(
    runner: Runner = _run, now: float | None = None, ticket: dict[str, Any] | None = None
) -> dict[str, bool]:
    """``kinit -R`` quand il reste moins de 20 % de la duree de vie, sans mot de passe (EXG-L22-04).

    Renvoie ``{"renewed", "due", "failed"}``. Un echec signifie que le ticket n'est plus
    renouvelable (ou expire) : l'utilisateur doit se reconnecter avec son mot de passe.
    """
    ticket = ticket if ticket is not None else current_ticket(runner)
    if ticket is None:
        return {"renewed": False, "due": False, "failed": False}
    moment = time.time() if now is None else now
    lifetime = ticket["end"] - ticket["start"]
    remaining = ticket["end"] - moment
    if lifetime <= 0 or remaining >= RENEWAL_THRESHOLD * lifetime:
        _set_renewal_failed(False)  # ticket sain (par exemple obtenu depuis un terminal)
        return {"renewed": False, "due": False, "failed": False}
    if remaining <= 0:
        _set_renewal_failed(True)  # expire : plus renouvelable
        return {"renewed": False, "due": True, "failed": True}
    try:
        done = runner(["kinit", "-R"], input=None, timeout=kinit_timeout())
    except (OSError, subprocess.SubprocessError):
        done = None
    if done is not None and done.returncode == 0:
        _set_renewal_failed(False)
        LOG.info("Ticket Kerberos renouvele")
        return {"renewed": True, "due": True, "failed": False}
    _set_renewal_failed(True)
    LOG.info("Ticket Kerberos non renouvelable : connexion a redemander")
    return {"renewed": False, "due": True, "failed": True}


def ticket_status(
    login: str | None,
    environ: Mapping[str, str] | None = None,
    runner: Runner = _run,
    now: float | None = None,
) -> dict[str, Any]:
    """Etat du ticket du ``login`` sans contacter le KDC, apres renouvellement (EXG-L22-04).

    ``state`` : ``ok``, ``expiring`` (moins de 30 min), ``absent`` (aucun ticket, ticket expire ou
    ticket d'un autre principal) ou ``None`` quand on ne peut rien dire (Kerberos indisponible,
    login inconnu ou invalide). Le renouvellement ne touche que le ticket du login demande.
    """
    reason = kerberos_unavailable_reason(environ)
    status: dict[str, Any] = {
        "available": reason is None,
        "reason": reason,
        "state": None,
        "principal": None,
        "expiresInS": None,
        "renewalFailed": False,
    }
    if reason is not None or not login or not login_valid(login):
        return status
    expected = build_principal(login, default_realm(environ))
    status["principal"] = expected
    ticket = current_ticket(runner)
    mine = ticket is not None and ticket["principal"].lower() == expected.lower()
    if mine and ticket is not None:
        if renew_if_needed(runner, now, ticket)["renewed"]:
            ticket = current_ticket(runner) or ticket
        status["renewalFailed"] = renewal_failed()
    remaining = (ticket["end"] - (time.time() if now is None else now)) if mine and ticket else 0
    if not mine or remaining <= 0:
        status["state"] = "absent"
        status["expiresInS"] = 0 if mine else None
    else:
        status["state"] = "expiring" if remaining < EXPIRING_THRESHOLD_SECONDS else "ok"
        status["expiresInS"] = int(remaining)
    return status


class KinitFailure(StrEnum):
    """Causes d'echec de ``kinit`` : cles communes aux extensions (``causes.py``, D-113)."""

    INVALID_LOGIN = "invalid_login"
    PASSWORD_REFUSED = "password_refused"  # arret : on ne passe pas a LDAP (EXG-L14-09)
    ACCOUNT_LOCKED = "account_locked"  # arret aussi : un autre essai n'aiderait pas (D-113)
    KDC_UNREACHABLE = "kdc_unreachable"
    CLOCK_SKEW = "clock_skew"
    UNKNOWN_PRINCIPAL = "unknown_principal"
    KINIT_MISSING = "kinit_missing"
    TIMEOUT = "timeout"
    OTHER = "other"


def classify_kinit_error(stderr: str) -> KinitFailure:
    text = stderr.lower()
    if "preauthentication failed" in text or "password incorrect" in text:
        return KinitFailure.PASSWORD_REFUSED
    if any(word in text for word in ("locked", "expired", "revoked", "disabled")):
        return KinitFailure.ACCOUNT_LOCKED
    if "clock skew" in text:
        return KinitFailure.CLOCK_SKEW
    if "cannot contact any kdc" in text or "cannot find kdc" in text or "network" in text:
        return KinitFailure.KDC_UNREACHABLE
    if "not found in kerberos database" in text or "client not found" in text:
        return KinitFailure.UNKNOWN_PRINCIPAL
    return KinitFailure.OTHER


def run_kinit(
    principal: str, password: str, runner: Runner = _run, timeout: float | None = None
) -> KinitFailure | None:
    """``kinit`` avec le mot de passe sur l'entree standard ; ``None`` si le ticket est obtenu."""
    if not login_valid(principal):  # defense en profondeur : jamais d'option dans argv
        return KinitFailure.INVALID_LOGIN
    timeout = kinit_timeout() if timeout is None else timeout
    try:
        done = runner(["kinit", principal], input=password + "\n", timeout=timeout)
    except FileNotFoundError:
        return KinitFailure.KINIT_MISSING
    except subprocess.TimeoutExpired:
        return KinitFailure.TIMEOUT
    except (OSError, subprocess.SubprocessError):
        return KinitFailure.OTHER
    if done.returncode == 0:
        _set_renewal_failed(False)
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
        realm = default_realm(self._environ)
        result = ProbeResult.UNKNOWN
        valid = bool(login) and login_valid(login or "")
        if login and valid:
            result = self._probe(conn_info, db_user(login))
        status = self.ticket(login if valid else None)
        ticket: bool | None = None if status["state"] is None else status["state"] != "absent"
        return {
            "login": env_login(self._environ),
            "method": result.value if login else None,
            "kerberos": {
                "available": status["available"],
                "reason": status["reason"],
                "realm": realm,
                "ticket": ticket,
                "state": status["state"],
                "expiresInS": status["expiresInS"],
                "renewalFailed": status["renewalFailed"],
            },
            "encrypted": str(conn_info.get("tlsmode", "")).lower() not in ("", "disable"),
        }

    def ticket(self, login: str | None) -> dict[str, Any]:
        """Etat du ticket Kerberos du ``login`` (renouvele si besoin), sans secret (EXG-L22-03)."""
        return ticket_status(login, self._environ, self._runner)

    def authenticate(self, conn_info: dict[str, Any], login: str, password: str) -> AuthOutcome:
        """Ouvre la connexion avec la premiere methode qui reussit ; un seul essai par methode."""
        if not login_valid(login):  # avant toute sonde, tout kinit (EXG-L22-01)
            raise ExplorerError(
                "INVALID_REQUEST", causes.message("invalid_login"), KinitFailure.INVALID_LOGIN.value
            )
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
        # Chaque raison est dite en clair (EXG-L22-02) ; `detail` garde les cles techniques.
        raise ExplorerError(
            "AUTH_UNAVAILABLE",
            "Aucune méthode d'authentification n'a abouti. "
            + " ".join(causes.describe_reason(reason) for reason in reasons),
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
            if failure in (KinitFailure.PASSWORD_REFUSED, KinitFailure.ACCOUNT_LOCKED):
                # Un seul essai, et pas d'autre methode avec ce mot de passe (EXG-L14-09, D-113).
                raise ExplorerError(
                    "AUTH_REFUSED", causes.message(failure.value), f"kinit:{failure.value}"
                )
            if failure is KinitFailure.INVALID_LOGIN:
                raise ExplorerError("INVALID_REQUEST", causes.message(failure.value), failure.value)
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
                raise ExplorerError(
                    "AUTH_REFUSED", causes.message("password_refused"), "password"
                ) from None
            reasons.append(f"password:{kind}")
            return None
