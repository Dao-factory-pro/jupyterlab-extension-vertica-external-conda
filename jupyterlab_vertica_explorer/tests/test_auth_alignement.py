"""Alignement Kerberos avec l'extension SMB (lot 22) : tout est simule, aucun Vertica ni KDC."""

from __future__ import annotations

import json
import pathlib
import subprocess
import time
from types import SimpleNamespace
from typing import Any

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import auth, causes, handlers
from jupyterlab_vertica_explorer.auth import Authenticator, KinitFailure, Method, ProbeResult
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.i18n import has_translation, translate

from .fakes import FakeConnector

MDP = "motdepasse-fictif-123"
CONN_INFO = {"host": "vertica.exemple.test", "port": 5433, "database": "db", "user": "dbadmin"}
PRINCIPAL = "alice@EXEMPLE.TEST"
RACINE = pathlib.Path(__file__).resolve().parents[2]


def krb_env(tmp_path, **extra):
    conf = tmp_path / "krb5.conf"
    conf.write_text(
        "[libdefaults]\n default_realm = EXEMPLE.TEST\n\n"
        "[realms]\n EXEMPLE.TEST = {\n  kdc = kdc.exemple.test\n }\n",
        encoding="utf-8",
    )
    return {"KRB5_CONFIG": str(conf), **extra}


def klist_text(principal: str, start: float, end: float) -> str:
    def fmt(moment: float) -> str:
        return time.strftime("%m/%d/%Y %H:%M:%S", time.localtime(moment))

    return (
        f"Ticket cache: FILE:/tmp/krb5cc_1\nDefault principal: {principal}\n\n"
        "Valid starting       Expires              Service principal\n"
        f"{fmt(start)}  {fmt(end)}  krbtgt/EXEMPLE.TEST@EXEMPLE.TEST\n"
    )


class Runner:
    """Remplace subprocess.run : ``klist`` renvoie le ticket, ``kinit`` repond selon le cas."""

    def __init__(self, ticket: str | None = None, kinit_stderr: str | None = None, renew_ok=True):
        self.ticket = ticket
        self.kinit_stderr = kinit_stderr
        self.renew_ok = renew_ok
        self.calls: list[tuple[list[str], str | None]] = []

    def __call__(self, args, *, input=None, timeout=None):
        self.calls.append((list(args), input))
        if args[0] == "klist":
            return subprocess.CompletedProcess(args, 0 if self.ticket else 1, self.ticket or "", "")
        if args == ["kinit", "-R"]:
            return subprocess.CompletedProcess(args, 0 if self.renew_ok else 1, "", "")
        if self.kinit_stderr is not None:
            return subprocess.CompletedProcess(args, 1, "", self.kinit_stderr)
        return subprocess.CompletedProcess(args, 0, "", "")

    def kinit_calls(self) -> list[list[str]]:
        return [args for args, _ in self.calls if args[0] == "kinit"]


@pytest.fixture(autouse=True)
def _etat_propre(monkeypatch):
    """Le drapeau de renouvellement est global au processus : chaque test repart de zero."""
    auth._set_renewal_failed(False)
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: True)
    for nom in ("KERBEROS_KINIT_TIMEOUT_SECONDS", "VEXP_KINIT_TIMEOUT_SECONDS"):
        monkeypatch.delenv(nom, raising=False)
    yield
    auth._set_renewal_failed(False)


def authenticator(tmp_path, runner, probe=ProbeResult.KERBEROS, connect=None, **env):
    calls: list[dict[str, Any]] = []
    probes: list[str] = []

    def default_connect(options):
        calls.append(dict(options))
        return SimpleNamespace(options=dict(options))

    def probe_fn(info, login):
        probes.append(login)
        return probe

    a = Authenticator(
        connect or default_connect,
        runner=runner,
        probe_fn=probe_fn,
        environ=krb_env(tmp_path, **env),
    )
    return a, calls, probes


# -- CA-L22-01 : login valide ----------------------------------------------------------------------
@pytest.mark.parametrize(
    "login", ["-X", "--help", "-", "a\nb", "a\x00b", "\x7fa", "", "@EXEMPLE.TEST", "a" * 257]
)
def test_CA_L22_01_login_invalide_refuse_avant_la_sonde_et_kinit(tmp_path, login):
    runner = Runner()
    a, calls, probes = authenticator(tmp_path, runner)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, login, MDP)
    assert exc.value.code == "INVALID_REQUEST"
    assert exc.value.message == causes.message("invalid_login")
    assert probes == [] and calls == [] and runner.calls == []  # ni sonde, ni klist, ni kinit
    assert MDP not in json.dumps(exc.value.to_dict())


@pytest.mark.parametrize("login", ["alice", "alice@EXEMPLE.TEST", "a-b", "DOMAINE\\alice"])
def test_CA_L22_01_logins_valides(login):
    assert auth.login_valid(login)


def test_CA_L22_01_run_kinit_ne_lance_jamais_une_option():
    runner = Runner()
    assert auth.run_kinit("-X", MDP, runner) is KinitFailure.INVALID_LOGIN
    assert runner.calls == []


# -- CA-L22-02 : causes communes -----------------------------------------------------------------
@pytest.mark.parametrize(
    ("stderr", "attendu"),
    [
        ("kinit: Preauthentication failed while getting initial credentials", "password_refused"),
        ("kinit: Password incorrect", "password_refused"),
        ("kinit: Client's credentials have been revoked", "account_locked"),
        ("kinit: Clients credentials have been revoked", "account_locked"),
        ("kinit: Client account locked out", "account_locked"),
        ("kinit: Password has expired", "account_locked"),
        ("kinit: Clock skew too great while getting initial credentials", "clock_skew"),
        ("kinit: Cannot contact any KDC for realm 'EXEMPLE.TEST'", "kdc_unreachable"),
        ("kinit: Client 'x@Y' not found in Kerberos database", "unknown_principal"),
        ("kinit: autre chose", "other"),
    ],
)
def test_CA_L22_02_classement_des_echecs_de_kinit_en_cles_communes(stderr, attendu):
    assert auth.classify_kinit_error(stderr).value == attendu
    assert attendu in causes.MESSAGES_FR


def test_CA_L22_02_kinit_absent_et_delai():
    def absent(*a, **k):
        raise FileNotFoundError("kinit")

    def lent(*a, **k):
        raise subprocess.TimeoutExpired("kinit", 1)

    assert auth.run_kinit("a@B", MDP, absent).value == "kinit_missing"
    assert auth.run_kinit("a@B", MDP, lent).value == "timeout"


def test_CA_L22_02_compte_verrouille_arrete_sans_ldap(tmp_path):
    runner = Runner(kinit_stderr="kinit: Client's credentials have been revoked")
    a, calls, _ = authenticator(tmp_path, runner)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_REFUSED"
    assert exc.value.message == causes.message("account_locked")
    assert exc.value.detail == "kinit:account_locked"
    assert calls == []  # un autre essai avec le meme mot de passe n'aiderait pas


def test_CA_L22_02_mot_de_passe_refuse_garde_le_meme_arret(tmp_path):
    runner = Runner(kinit_stderr="kinit: Preauthentication failed")
    a, calls, _ = authenticator(tmp_path, runner)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_REFUSED"
    assert exc.value.message == causes.message("password_refused")
    assert calls == []


# -- CA-L22-03 : messages par cause, en francais et en anglais ---------------------------------
def test_CA_L22_03_chaque_cause_a_un_message_francais_et_anglais():
    assert set(causes.MESSAGES_FR) == set(causes.MESSAGES_EN)
    for cle, francais in causes.MESSAGES_FR.items():
        assert has_translation(francais), cle
        anglais = translate(francais, "en")
        assert anglais == causes.MESSAGES_EN[cle]
        assert not set("éèêàçùôîâû«»") & set(anglais), cle


def test_CA_L22_03_toutes_les_methodes_en_echec_disent_pourquoi(tmp_path):
    def injoignable(options):
        raise OSError("Connection refused")

    runner = Runner(kinit_stderr="kinit: Cannot contact any KDC")
    a, _, _ = authenticator(tmp_path, runner, connect=injoignable)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_UNAVAILABLE"
    assert causes.MESSAGES_FR["kdc_unreachable"] in exc.value.message
    assert "Mot de passe : Serveur Vertica injoignable." in exc.value.message
    assert exc.value.detail == "kerberos:kdc_unreachable,password:unreachable"
    anglais = translate(exc.value.message, "en")
    assert anglais.startswith("No authentication method succeeded. Kerberos: ")
    assert causes.MESSAGES_EN["kdc_unreachable"] in anglais
    assert "Password: Vertica server unreachable." in anglais
    assert not set("éèêàçùôîâû«»") & set(anglais)
    assert MDP not in json.dumps(exc.value.to_dict())


def test_CA_L22_03_kerberos_indisponible_est_dit_en_clair(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: False)

    def injoignable(options):
        raise OSError("Connection refused")

    a, _, _ = authenticator(tmp_path, Runner(), connect=injoignable)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert "Kerberos : Bibliothèque Kerberos Python absente" in exc.value.message
    assert "Kerberos: Kerberos Python library missing" in translate(exc.value.message, "en")


# -- CA-L22-04 : etat du ticket -------------------------------------------------------------------
def etat(tmp_path, ticket, login="alice", now=None, **env):
    return auth.ticket_status(login, krb_env(tmp_path, **env), Runner(ticket=ticket), now=now)


def test_CA_L22_04_ticket_ok_expire_bientot_ou_absent(tmp_path):
    maintenant = time.time()
    ok = etat(tmp_path, klist_text(PRINCIPAL, maintenant - 3600, maintenant + 7 * 3600))
    assert ok["state"] == "ok" and ok["principal"] == PRINCIPAL
    assert 7 * 3600 - 10 < ok["expiresInS"] <= 7 * 3600
    bientot = etat(tmp_path, klist_text(PRINCIPAL, maintenant - 3600, maintenant + 20 * 60))
    assert bientot["state"] == "expiring" and bientot["expiresInS"] <= 20 * 60
    expire = etat(tmp_path, klist_text(PRINCIPAL, maintenant - 7200, maintenant - 60))
    assert expire["state"] == "absent" and expire["expiresInS"] == 0
    aucun = etat(tmp_path, None)
    assert aucun["state"] == "absent" and aucun["expiresInS"] is None


def test_CA_L22_04_le_ticket_d_un_autre_principal_ne_compte_pas(tmp_path):
    maintenant = time.time()
    autre = klist_text("bob@EXEMPLE.TEST", maintenant - 60, maintenant + 36000)
    runner = Runner(ticket=autre)
    statut = auth.ticket_status("alice", krb_env(tmp_path), runner)
    assert statut["state"] == "absent"
    assert runner.kinit_calls() == []  # on ne renouvelle jamais le ticket d'un autre


def test_CA_L22_04_rien_a_dire_sans_kerberos_ni_login(tmp_path, monkeypatch):
    ticket = klist_text(PRINCIPAL, time.time() - 60, time.time() + 3600)
    sans_login = etat(tmp_path, ticket, login=None)
    assert sans_login["state"] is None and sans_login["available"] is True
    invalide = etat(tmp_path, ticket, login="-X")
    assert invalide["state"] is None
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: False)
    sans_lib = etat(tmp_path, ticket)
    assert sans_lib == {
        "available": False,
        "reason": "no_library",
        "state": None,
        "principal": None,
        "expiresInS": None,
        "renewalFailed": False,
    }
    sans_conf = auth.ticket_status("alice", {"KRB5_CONFIG": str(tmp_path / "absent")}, Runner())
    assert sans_conf["reason"] == "no_config" and sans_conf["state"] is None


def test_CA_L22_04_le_domaine_de_l_environnement_est_utilise(tmp_path):
    maintenant = time.time()
    ticket = klist_text("alice@AUTRE.TEST", maintenant - 60, maintenant + 36000)
    statut = etat(tmp_path, ticket, KERBEROS_DEFAULT_REALM="AUTRE.TEST")
    assert statut["state"] == "ok" and statut["principal"] == "alice@AUTRE.TEST"


# -- CA-L22-05 : renouvellement ----------------------------------------------------------------
def test_CA_L22_05_renouvellement_sous_20_pour_cent_sans_mot_de_passe():
    maintenant = 1_000_000.0
    ticket = {"principal": PRINCIPAL, "start": maintenant - 9 * 3600, "end": maintenant + 3600}
    runner = Runner()
    resultat = auth.renew_if_needed(runner, now=maintenant, ticket=ticket)
    assert resultat == {"renewed": True, "due": True, "failed": False}
    assert runner.kinit_calls() == [["kinit", "-R"]]
    assert runner.calls[-1][1] is None  # aucun mot de passe sur l'entree standard
    assert auth.renewal_failed() is False


def test_CA_L22_05_ticket_encore_long_pas_de_renouvellement():
    maintenant = 1_000_000.0
    ticket = {"principal": PRINCIPAL, "start": maintenant - 3600, "end": maintenant + 9 * 3600}
    runner = Runner()
    assert auth.renew_if_needed(runner, now=maintenant, ticket=ticket) == {
        "renewed": False,
        "due": False,
        "failed": False,
    }
    assert runner.kinit_calls() == []


def test_CA_L22_05_echec_du_renouvellement_puis_ticket_sain_remet_le_drapeau_a_zero():
    maintenant = 1_000_000.0
    proche = {"principal": PRINCIPAL, "start": maintenant - 9 * 3600, "end": maintenant + 3600}
    resultat = auth.renew_if_needed(Runner(renew_ok=False), now=maintenant, ticket=proche)
    assert resultat == {"renewed": False, "due": True, "failed": True}
    assert auth.renewal_failed() is True
    sain = {"principal": PRINCIPAL, "start": maintenant - 60, "end": maintenant + 10 * 3600}
    # Un ticket obtenu depuis un terminal, par exemple, efface l'echec.
    auth.renew_if_needed(Runner(), now=maintenant, ticket=sain)
    assert auth.renewal_failed() is False


def test_CA_L22_05_ticket_expire_est_non_renouvelable():
    maintenant = 1_000_000.0
    expire = {"principal": PRINCIPAL, "start": maintenant - 9 * 3600, "end": maintenant - 5}
    runner = Runner()
    assert auth.renew_if_needed(runner, now=maintenant, ticket=expire)["failed"] is True
    assert runner.kinit_calls() == []  # inutile de lancer kinit -R sur un ticket expire


def test_CA_L22_05_kinit_reussi_remet_le_drapeau_a_zero():
    auth._set_renewal_failed(True)
    assert auth.run_kinit(PRINCIPAL, MDP, Runner()) is None
    assert auth.renewal_failed() is False


def test_CA_L22_05_ticket_status_renouvelle_puis_relit_le_ticket(tmp_path):
    maintenant = time.time()
    avant = klist_text(PRINCIPAL, maintenant - 9 * 3600, maintenant + 3600)
    apres = klist_text(PRINCIPAL, maintenant, maintenant + 10 * 3600)

    class Renouvelable(Runner):
        def __call__(self, args, *, input=None, timeout=None):
            if args == ["kinit", "-R"]:
                self.ticket = apres
            return super().__call__(args, input=input, timeout=timeout)

    runner = Renouvelable(ticket=avant)
    statut = auth.ticket_status("alice", krb_env(tmp_path), runner)
    assert runner.kinit_calls() == [["kinit", "-R"]]
    assert statut["state"] == "ok" and statut["expiresInS"] > 9 * 3600
    assert statut["renewalFailed"] is False


def test_CA_L22_05_ticket_non_renouvelable_est_signale(tmp_path):
    maintenant = time.time()
    avant = klist_text(PRINCIPAL, maintenant - 9 * 3600, maintenant + 1200)
    runner = Runner(ticket=avant, renew_ok=False)
    statut = auth.ticket_status("alice", krb_env(tmp_path), runner)
    assert statut["renewalFailed"] is True and statut["state"] == "expiring"


# -- CA-L22-06 : route sans secret ----------------------------------------------------------------
@pytest.fixture
def api(jp_web_app, monkeypatch, tmp_path):
    connector = FakeConnector(["prod"])
    state = handlers.ExplorerState(manager=None)
    state.manager._lister = connector.lister  # type: ignore[assignment]
    monkeypatch.setattr(
        "jupyterlab_vertica_explorer.connection_file.read_dsn", lambda name: dict(CONN_INFO)
    )
    monkeypatch.setenv("KRB5_CONFIG", krb_env(tmp_path)["KRB5_CONFIG"])
    monkeypatch.delenv("kerberos_user_name", raising=False)
    maintenant = time.time()
    runner = Runner(ticket=klist_text(PRINCIPAL, maintenant - 3600, maintenant + 36000))
    state.authenticator = Authenticator(
        lambda options: SimpleNamespace(options=options),
        runner=runner,
        probe_fn=lambda info, login: ProbeResult.KERBEROS,
    )
    handlers.setup_route_handlers(jp_web_app, state)
    return SimpleNamespace(state=state)


async def test_CA_L22_06_route_ticket_sans_login_ne_dit_rien(jp_fetch, api):
    reponse = await jp_fetch("vertica-explorer", "api", "connections", "prod", "kerberos-ticket")
    corps = json.loads(reponse.body)
    assert corps["state"] is None and corps["available"] is True


async def test_CA_L22_06_route_ticket_avec_login_de_l_environnement(jp_fetch, api, monkeypatch):
    monkeypatch.setenv("kerberos_user_name", "alice")
    reponse = await jp_fetch("vertica-explorer", "api", "connections", "prod", "kerberos-ticket")
    corps = json.loads(reponse.body)
    assert corps["state"] == "ok" and corps["principal"] == PRINCIPAL
    assert set(corps) == {
        "available",
        "reason",
        "state",
        "principal",
        "expiresInS",
        "renewalFailed",
    }


async def test_CA_L22_06_route_ticket_utilise_le_login_retenu_apres_authentification(jp_fetch, api):
    api.state.manager.remember_auth("prod", "alice", "kerberos")
    corps = json.loads(
        (await jp_fetch("vertica-explorer", "api", "connections", "prod", "kerberos-ticket")).body
    )
    assert corps["state"] == "ok"
    # Une authentification par mot de passe n'est jamais retenue.
    api.state.manager.remember_auth("prod", "alice", "password")
    assert api.state.manager.remembered_login("prod") is None


async def test_CA_L22_06_route_ticket_connexion_inconnue(jp_fetch, api):
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch("vertica-explorer", "api", "connections", "inconnue", "kerberos-ticket")
    assert exc.value.code == 404


async def test_CA_L22_06_auth_info_porte_l_etat_du_ticket(jp_fetch, api, monkeypatch):
    monkeypatch.setenv("kerberos_user_name", "alice")
    reponse = await jp_fetch("vertica-explorer", "api", "connections", "prod", "auth-info")
    kerberos = json.loads(reponse.body)["kerberos"]
    assert kerberos["state"] == "ok" and kerberos["ticket"] is True
    assert kerberos["renewalFailed"] is False and kerberos["expiresInS"] > 0


async def test_CA_L22_01_la_route_authenticate_refuse_un_login_invalide(jp_fetch, api):
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer",
            "api",
            "connections",
            "prod",
            "authenticate",
            method="POST",
            body=json.dumps({"login": "-X", "password": MDP}),
        )
    assert exc.value.code == 400
    corps = json.loads(exc.value.response.body)
    assert corps["code"] == "INVALID_REQUEST" and MDP not in json.dumps(corps)


# -- CA-L22-07 : delai commun ---------------------------------------------------------------------
def test_CA_L22_07_delai_de_kinit_nouvelle_variable_puis_ancienne(monkeypatch):
    assert auth.kinit_timeout() == auth.KINIT_TIMEOUT_SECONDS
    monkeypatch.setenv("VEXP_KINIT_TIMEOUT_SECONDS", "30")
    assert auth.kinit_timeout() == 30  # l'ancien nom reste lu
    monkeypatch.setenv("KERBEROS_KINIT_TIMEOUT_SECONDS", "7")
    assert auth.kinit_timeout() == 7  # le nom commun l'emporte
    monkeypatch.setenv("KERBEROS_KINIT_TIMEOUT_SECONDS", "n'importe quoi")
    assert auth.kinit_timeout() == 30  # valeur illisible : on retombe sur l'ancien nom


# -- CA-L22-09 : document commun -----------------------------------------------------------------
def test_CA_L22_09_le_document_commun_liste_les_cles_de_causes():
    texte = (RACINE / "docs" / "kerberos-commun.md").read_text(encoding="utf-8")
    for cle, francais in causes.MESSAGES_FR.items():
        assert f"`{cle}`" in texte, cle
        assert francais in texte, cle
        assert causes.MESSAGES_EN[cle] in texte, cle
    for variable in ("KERBEROS_KINIT_TIMEOUT_SECONDS", "kerberos_user_name", "KRB5_CONFIG"):
        assert variable in texte


def test_CA_L22_03_methodes_inchangees_apres_alignement():
    """Garde-fou : l'ordre Kerberos puis LDAP du lot 14 n'a pas bouge (D-102)."""
    assert auth.methods_for(ProbeResult.LDAP) == [Method.KERBEROS, Method.LDAP]
