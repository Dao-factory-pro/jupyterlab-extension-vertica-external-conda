"""Authentification Kerberos et LDAP (lot 14) : tout est simule, aucun Vertica ni KDC."""

from __future__ import annotations

import json
import logging
import subprocess
import time
from types import SimpleNamespace
from typing import Any

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import auth, handlers
from jupyterlab_vertica_explorer.auth import (
    Authenticator,
    KinitFailure,
    Method,
    ProbeResult,
    _FirstAuthRead,
)
from jupyterlab_vertica_explorer.errors import ExplorerError

from .fakes import FakeConnection, FakeConnector

MDP = "motdepasse-fictif-123"
JETON = "jeton-fictif"  # valeur manifestement fictive (AGENTS.md)
CONN_INFO = {"host": "vertica.example", "port": 5433, "database": "db", "user": "dbadmin"}


def krb_env(tmp_path, **extra):
    conf = tmp_path / "krb5.conf"
    conf.write_text(
        "[libdefaults]\n default_realm = EXEMPLE.FR\n\n"
        "[realms]\n EXEMPLE.FR = {\n  kdc = kdc.exemple.fr\n }\n",
        encoding="utf-8",
    )
    return {"KRB5_CONFIG": str(conf), **extra}


def klist_text(principal: str, expires: float) -> str:
    stamp = time.strftime("%m/%d/%Y %H:%M:%S", time.localtime(expires))
    start = time.strftime("%m/%d/%Y %H:%M:%S", time.localtime(expires - 3600))
    return (
        f"Ticket cache: FILE:/tmp/krb5cc_1\nDefault principal: {principal}\n\n"
        f"Valid starting       Expires              Service principal\n"
        f"{start}  {stamp}  krbtgt/EXEMPLE.FR@EXEMPLE.FR\n"
    )


class FakeRunner:
    """Remplace subprocess.run pour klist et kinit."""

    def __init__(self, ticket: str | None = None, kinit_stderr: str | None = None, kinit_rc=0):
        self.ticket = ticket
        self.kinit_stderr = kinit_stderr
        self.kinit_rc = kinit_rc
        self.calls: list[tuple[list[str], str | None]] = []

    def __call__(self, args, *, input=None, timeout=None):
        self.calls.append((list(args), input))
        if args[0] == "klist":
            return subprocess.CompletedProcess(args, 0 if self.ticket else 1, self.ticket or "", "")
        rc = self.kinit_rc if self.kinit_stderr is None else 1
        return subprocess.CompletedProcess(args, rc, "", self.kinit_stderr or "")


# -- CA-L14-01 : ordre des methodes ------------------------------------------------------------
def test_CA_L14_01_ordre_des_methodes_selon_la_reponse_de_vertica():
    assert auth.methods_for(ProbeResult.KERBEROS) == [Method.KERBEROS, Method.LDAP]  # D-102
    assert auth.methods_for(ProbeResult.LDAP) == [Method.KERBEROS, Method.LDAP]  # D-102
    assert auth.methods_for(ProbeResult.UNKNOWN) == [Method.KERBEROS, Method.LDAP]
    assert auth.methods_for(ProbeResult.NONE) == []
    assert auth.methods_for(ProbeResult.OAUTH) == []


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        (0, ProbeResult.NONE),
        (7, ProbeResult.KERBEROS),
        (3, ProbeResult.LDAP),
        (5, ProbeResult.LDAP),
        (65536 + 5, ProbeResult.LDAP),
        (65536 + 512, ProbeResult.LDAP),
        (12, ProbeResult.OAUTH),
        (99, ProbeResult.UNKNOWN),
    ],
)
def test_CA_L14_01_codes_de_la_demande_d_authentification(code, expected):
    assert auth.classify_code(code) is expected


# -- CA-L14-02 : la sonde ----------------------------------------------------------------------
def make_probe_class(code=None, boom: Exception | None = None, seen: list | None = None):
    class FakeProbe:
        def __init__(self, options):
            if seen is not None:
                seen.append(dict(options))
            if boom is not None:
                raise boom
            raise _FirstAuthRead(code)

    return lambda: FakeProbe


def test_CA_L14_02_la_sonde_lit_la_premiere_demande_sans_envoyer_de_secret():
    seen: list[dict[str, Any]] = []
    info = {**CONN_INFO, "password": MDP, "oauth_access_token": JETON}
    result = auth.probe(info, "alice", 2.0, connection_class=make_probe_class(7, seen=seen))
    assert result is ProbeResult.KERBEROS
    options = seen[0]
    assert options["user"] == "alice"
    assert options["connection_timeout"] == 2.0
    assert "password" not in options and "oauth_access_token" not in options
    assert MDP not in json.dumps(options)


def test_CA_L14_02_sonde_en_echec_ou_reponse_inattendue_donne_inconnu():
    assert auth.probe(CONN_INFO, "a", 1, make_probe_class(None)) is ProbeResult.UNKNOWN
    assert (
        auth.probe(CONN_INFO, "a", 1, make_probe_class(boom=OSError("réseau")))
        is ProbeResult.UNKNOWN
    )

    def broken():
        raise ImportError("vertica_python trop ancien")

    assert auth.probe(CONN_INFO, "a", 1, connection_class=broken) is ProbeResult.UNKNOWN


def test_CA_L14_02_la_vraie_sous_classe_se_construit_et_ne_connait_pas_le_mot_de_passe():
    cls = auth._probe_connection_class()
    assert cls.__name__ == "ProbeConnection"
    assert "startup_connection" in cls.__dict__


# -- CA-L14-03 : Kerberos disponible, principal ------------------------------------------------
def test_CA_L14_03_krb5_conf_absent_ou_module_manquant(tmp_path, monkeypatch):
    absent = {"KRB5_CONFIG": str(tmp_path / "nope.conf")}
    assert auth.krb5_config_path(absent) is None
    assert auth.kerberos_unavailable_reason(absent) == "no_config"
    env = krb_env(tmp_path)
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: False)
    assert auth.kerberos_unavailable_reason(env) == "no_library"
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: True)
    assert auth.kerberos_unavailable_reason(env) is None


def test_CA_L14_03_domaine_et_principal(tmp_path):
    assert (
        auth.default_realm({**krb_env(tmp_path), "KERBEROS_DEFAULT_REALM": "AUTRE.FR"})
        == "AUTRE.FR"
    )
    assert auth.default_realm(krb_env(tmp_path)) == "EXEMPLE.FR"  # lu dans krb5.conf
    assert auth.default_realm({"KRB5_CONFIG": str(tmp_path / "nope")}) is None
    assert auth.build_principal("alice", "EXEMPLE.FR") == "alice@EXEMPLE.FR"
    assert auth.build_principal("alice@AUTRE.FR", "EXEMPLE.FR") == "alice@AUTRE.FR"
    assert auth.build_principal("alice", None) == "alice"
    assert auth.db_user("alice@EXEMPLE.FR") == "alice"


def test_CA_L14_03_login_lu_dans_kerberos_user_name():
    assert auth.env_login({"kerberos_user_name": " alice "}) == "alice"
    assert auth.env_login({"kerberos_user_name": ""}) is None
    assert auth.env_login({"KERBEROS_USER_NAME": "alice"}) is None  # le nom est respecte tel quel
    assert auth.env_login({}) is None


# -- CA-L14-04 : ticket et kinit -----------------------------------------------------------------
def test_CA_L14_04_ticket_valide_ou_expire():
    future = klist_text("alice@EXEMPLE.FR", time.time() + 3600)
    assert auth.has_valid_ticket("alice@EXEMPLE.FR", FakeRunner(ticket=future))
    expired = klist_text("alice@EXEMPLE.FR", time.time() - 60)
    assert not auth.has_valid_ticket("alice@EXEMPLE.FR", FakeRunner(ticket=expired))
    assert not auth.has_valid_ticket("bob@EXEMPLE.FR", FakeRunner(ticket=future))  # autre principal
    assert not auth.has_valid_ticket("alice@EXEMPLE.FR", FakeRunner(ticket=None))


def test_CA_L14_04_kinit_recoit_le_mot_de_passe_par_l_entree_standard_seulement():
    runner = FakeRunner()
    assert auth.run_kinit("alice@EXEMPLE.FR", MDP, runner) is None
    args, stdin = runner.calls[0]
    assert args == ["kinit", "alice@EXEMPLE.FR"]
    assert MDP not in " ".join(args)
    assert stdin == MDP + "\n"


@pytest.mark.parametrize(
    ("stderr", "expected"),
    [
        (
            "kinit: Preauthentication failed while getting initial credentials",
            KinitFailure.PASSWORD_REFUSED,
        ),
        (
            "kinit: Password incorrect while getting initial credentials",
            KinitFailure.PASSWORD_REFUSED,
        ),
        ("kinit: Cannot contact any KDC for realm 'EXEMPLE.FR'", KinitFailure.KDC_UNREACHABLE),
        ("kinit: Clock skew too great while getting initial credentials", KinitFailure.CLOCK_SKEW),
        ("kinit: Client 'x@Y' not found in Kerberos database", KinitFailure.UNKNOWN_PRINCIPAL),
        ("kinit: autre chose", KinitFailure.OTHER),
    ],
)
def test_CA_L14_04_classement_des_echecs_de_kinit(stderr, expected):
    assert auth.classify_kinit_error(stderr) is expected
    assert auth.run_kinit("a@B", MDP, FakeRunner(kinit_stderr=stderr)) is expected


def test_CA_L14_04_kinit_absent_ou_trop_lent():
    def missing(*a, **k):
        raise FileNotFoundError("kinit")

    def slow(*a, **k):
        raise subprocess.TimeoutExpired("kinit", 1)

    assert auth.run_kinit("a@B", MDP, missing) is KinitFailure.KINIT_MISSING
    assert auth.run_kinit("a@B", MDP, slow) is KinitFailure.TIMEOUT


# -- CA-L14-05 : un seul essai -----------------------------------------------------------------
def authenticator(tmp_path, monkeypatch, probe_result, runner=None, connect=None, krb=True, **env):
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: krb)
    calls: list[dict[str, Any]] = []

    def default_connect(options):
        calls.append(dict(options))
        return SimpleNamespace(options=dict(options))

    a = Authenticator(
        connect or default_connect,
        runner=runner or FakeRunner(),
        probe_fn=lambda info, login: probe_result,
        environ=krb_env(tmp_path, **env),
    )
    return a, calls


def test_CA_L14_05_kerberos_avec_ticket_valide_sans_kinit(tmp_path, monkeypatch):
    runner = FakeRunner(ticket=klist_text("alice@EXEMPLE.FR", time.time() + 3600))
    a, calls = authenticator(tmp_path, monkeypatch, ProbeResult.KERBEROS, runner)
    outcome = a.authenticate(CONN_INFO, "alice", MDP)
    assert outcome.method is Method.KERBEROS
    assert [c[0][0] for c in runner.calls] == ["klist"]  # aucun kinit
    options = calls[0]
    assert options["user"] == "alice" and "password" not in options
    assert options["kerberos_service_name"] == "vertica"
    assert options["kerberos_host_name"] == "vertica.example"


def test_CA_L14_05_kerberos_sans_ticket_lance_kinit(tmp_path, monkeypatch):
    runner = FakeRunner(ticket=None)
    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.KERBEROS, runner)
    assert a.authenticate(CONN_INFO, "alice", MDP).method is Method.KERBEROS
    assert [c[0][0] for c in runner.calls] == ["klist", "kinit"]
    assert runner.calls[1][0] == ["kinit", "alice@EXEMPLE.FR"]
    assert runner.calls[1][1] == MDP + "\n"


def test_CA_L14_05_mot_de_passe_refuse_par_kinit_arrete_sans_ldap(tmp_path, monkeypatch):
    runner = FakeRunner(kinit_stderr="kinit: Preauthentication failed")
    a, calls = authenticator(tmp_path, monkeypatch, ProbeResult.UNKNOWN, runner)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_REFUSED"
    assert calls == []  # ni Kerberos ni LDAP : un seul essai


def test_CA_L14_05_kdc_injoignable_passe_a_ldap_avec_le_meme_mot_de_passe(tmp_path, monkeypatch):
    runner = FakeRunner(kinit_stderr="kinit: Cannot contact any KDC")
    a, calls = authenticator(tmp_path, monkeypatch, ProbeResult.UNKNOWN, runner)
    outcome = a.authenticate(CONN_INFO, "alice", MDP)
    assert outcome.method is Method.LDAP
    assert calls[0]["user"] == "alice" and calls[0]["password"] == MDP
    assert "kerberos_service_name" not in calls[0]


def test_CA_L14_05_kerberos_en_premier_ldap_en_secours_meme_si_la_sonde_dit_mot_de_passe(
    tmp_path, monkeypatch
):
    runner = FakeRunner(kinit_stderr="kinit: Cannot contact any KDC")
    a, calls = authenticator(tmp_path, monkeypatch, ProbeResult.LDAP, runner)
    outcome = a.authenticate(CONN_INFO, "alice", MDP)
    assert outcome.method is Method.LDAP  # D-102 : Kerberos essayé d'abord, LDAP en secours
    assert [c[0][0] for c in runner.calls][-1] == "kinit"
    assert calls[0]["password"] == MDP


def test_CA_L14_05_kerberos_et_ldap_sans_issue_donnent_methode_indisponible(tmp_path, monkeypatch):
    def down(options):
        raise OSError("Connection refused")

    runner = FakeRunner(kinit_stderr="kinit: Cannot contact any KDC")
    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.KERBEROS, runner, connect=down)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_UNAVAILABLE"
    assert "kerberos:kdc_unreachable" in exc.value.detail


def test_CA_L14_05_ldap_refuse_arrete(tmp_path, monkeypatch):
    def refuse(options):
        raise RuntimeError("Authentication failed for username 'alice'")

    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.LDAP, connect=refuse)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_REFUSED"


def test_CA_L14_05_reseau_coupe_pendant_ldap_n_est_pas_un_mot_de_passe_refuse(
    tmp_path, monkeypatch
):
    def down(options):
        raise OSError("Connection refused")

    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.LDAP, connect=down)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_UNAVAILABLE"


def test_CA_L14_05_oauth_et_aucune_authentification(tmp_path, monkeypatch):
    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.OAUTH)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert exc.value.code == "AUTH_UNAVAILABLE"
    none, _ = authenticator(tmp_path, monkeypatch, ProbeResult.NONE)
    assert none.authenticate(CONN_INFO, "alice", MDP).method is Method.LDAP


# -- CA-L14-11 : module Kerberos absent --------------------------------------------------------
def test_CA_L14_11_module_absent_desactive_kerberos_sans_erreur(tmp_path, monkeypatch):
    a, calls = authenticator(tmp_path, monkeypatch, ProbeResult.UNKNOWN, krb=False)
    outcome = a.authenticate(CONN_INFO, "alice", MDP)
    assert outcome.method is Method.LDAP
    assert calls[0]["password"] == MDP
    info = a.info(CONN_INFO, "alice")
    assert info["kerberos"]["available"] is False
    assert info["kerberos"]["reason"] == "no_library"


# -- CA-L14-06 : aucun secret ---------------------------------------------------------------------
def test_CA_L14_06_le_mot_de_passe_n_apparait_dans_aucune_trace(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    runner = FakeRunner(kinit_stderr="kinit: Preauthentication failed")
    a, _ = authenticator(tmp_path, monkeypatch, ProbeResult.UNKNOWN, runner)
    with pytest.raises(ExplorerError) as exc:
        a.authenticate(CONN_INFO, "alice", MDP)
    assert MDP not in json.dumps(exc.value.to_dict())
    assert MDP not in caplog.text

    def refuse(options):
        raise RuntimeError(f"Authentication failed for password {options['password']}")

    b, _ = authenticator(tmp_path, monkeypatch, ProbeResult.LDAP, connect=refuse)
    with pytest.raises(ExplorerError) as exc2:
        b.authenticate(CONN_INFO, "alice", MDP)
    assert MDP not in json.dumps(exc2.value.to_dict())
    assert MDP not in caplog.text


def test_CA_L14_06_info_ne_contient_aucun_secret(tmp_path, monkeypatch):
    runner = FakeRunner(ticket=klist_text("alice@EXEMPLE.FR", time.time() + 3600))
    a, _ = authenticator(
        tmp_path, monkeypatch, ProbeResult.KERBEROS, runner, kerberos_user_name="alice"
    )
    info = a.info({**CONN_INFO, "password": MDP, "tlsmode": "require"}, "alice")
    expires = info["kerberos"].pop("expiresInS")
    assert 3000 < expires <= 3600
    assert info == {
        "login": "alice",
        "method": "kerberos",
        "kerberos": {
            "available": True,
            "reason": None,
            "realm": "EXEMPLE.FR",
            "ticket": True,
            "state": "ok",
            "renewalFailed": False,
        },
        "encrypted": True,
    }
    assert MDP not in json.dumps(info)
    assert a.info(CONN_INFO, None)["method"] is None


# -- routes ---------------------------------------------------------------------------
@pytest.fixture
def api(jp_web_app, monkeypatch, tmp_path):
    connector = FakeConnector(["prod"])
    state = handlers.ExplorerState(manager=None)
    state.manager._lister = connector.lister  # type: ignore[assignment]
    monkeypatch.setattr(
        "jupyterlab_vertica_explorer.connection_file.read_dsn", lambda name: dict(CONN_INFO)
    )
    monkeypatch.setattr(auth, "kerberos_module_available", lambda: True)
    monkeypatch.setenv("KRB5_CONFIG", krb_env(tmp_path)["KRB5_CONFIG"])
    monkeypatch.setenv("kerberos_user_name", "alice")
    holder = SimpleNamespace(connects=[], probe=ProbeResult.LDAP, fail=None, fail_second=False)

    def connect(options):
        holder.connects.append(dict(options))
        if holder.fail:
            raise holder.fail
        if holder.fail_second and len(holder.connects) > 1:
            raise RuntimeError("limite de sessions atteinte")
        return FakeConnection()

    state.authenticator = Authenticator(
        connect, runner=FakeRunner(), probe_fn=lambda info, login: holder.probe
    )
    handlers.setup_route_handlers(jp_web_app, state)
    holder.state = state
    return holder


async def test_CA_L14_06_auth_info_donne_le_login_de_l_environnement_sans_secret(jp_fetch, api):
    response = await jp_fetch("vertica-explorer", "api", "connections", "prod", "auth-info")
    body = json.loads(response.body)
    assert body["login"] == "alice" and body["method"] == "password"
    detail = await jp_fetch(
        "vertica-explorer", "api", "connections", "prod", "auth-info", params={"login": "alice"}
    )
    assert json.loads(detail.body)["method"] == "password"


async def test_CA_L14_06_authenticate_ouvre_la_session_et_ne_renvoie_aucun_secret(
    jp_fetch, api, caplog
):
    caplog.set_level(logging.DEBUG)
    response = await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "prod",
        "authenticate",
        method="POST",
        body=json.dumps({"login": "alice", "password": MDP}),
    )
    assert json.loads(response.body) == {"method": "kerberos", "connected": True}  # D-102
    assert MDP not in response.body.decode()
    assert MDP not in caplog.text
    assert "prod" in api.state.manager.open_session_names()
    # Mot de passe conserve nulle part (EXG-L14-12) : ni sessions, ni identite retenue.
    # Kerberos retient seulement l'identité (login, méthode), jamais le mot de passe.
    assert api.state.manager._auth == {"prod": {"login": "alice", "method": "kerberos"}}


async def test_CA_L14_06_mot_de_passe_refuse_donne_401_sans_secret(jp_fetch, api):
    api.fail = RuntimeError("Authentication failed")
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer",
            "api",
            "connections",
            "prod",
            "authenticate",
            method="POST",
            body=json.dumps({"login": "alice", "password": MDP}),
        )
    assert exc.value.code == 401
    body = json.loads(exc.value.response.body)
    assert body["code"] == "AUTH_REFUSED"
    assert MDP not in json.dumps(body)


async def test_CA_L14_06_authenticate_exige_login_et_mot_de_passe(jp_fetch, api):
    for payload in ({"login": "alice"}, {"password": MDP}, {"login": "", "password": ""}):
        with pytest.raises(HTTPClientError) as exc:
            await jp_fetch(
                "vertica-explorer",
                "api",
                "connections",
                "prod",
                "authenticate",
                method="POST",
                body=json.dumps(payload),
            )
        assert exc.value.code == 400


async def test_CA_L14_05_kerberos_retient_l_identite_sans_mot_de_passe(jp_fetch, api):
    api.probe = ProbeResult.KERBEROS
    response = await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "prod",
        "authenticate",
        method="POST",
        body=json.dumps({"login": "alice", "password": MDP}),
    )
    assert json.loads(response.body)["method"] == "kerberos"
    assert api.state.manager._auth == {"prod": {"login": "alice", "method": "kerberos"}}
    assert MDP not in json.dumps(api.state.manager._auth)


async def test_CA_L14_05_session_d_ecriture_ouverte_a_la_demande(jp_fetch, api):
    await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "prod",
        "authenticate",
        method="POST",
        body=json.dumps({"login": "alice", "password": MDP, "write": True}),
    )
    assert "prod" in api.state.manager.open_write_session_names()
    assert "prod" not in api.state.manager.open_session_names()


async def test_session_du_catalogue_ouverte_a_l_authentification(jp_fetch, api):
    """D-73 : le mot de passe n'est pas gardé : la session du catalogue s'ouvre tout de suite."""
    from jupyterlab_vertica_explorer.connections import catalog_key

    await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "prod",
        "authenticate",
        method="POST",
        body=json.dumps({"login": "alice", "password": MDP}),
    )
    assert len(api.connects) == 2  # lecture + catalogue
    assert catalog_key("prod") in api.state.manager._sessions
    assert api.state.manager.catalog_channel_available("prod") is True


async def test_l_echec_de_la_session_du_catalogue_n_echoue_pas_l_authentification(jp_fetch, api):
    api.fail_second = True
    response = await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "prod",
        "authenticate",
        method="POST",
        body=json.dumps({"login": "alice", "password": MDP}),
    )
    assert json.loads(response.body)["connected"] is True
    assert "prod" in api.state.manager.open_session_names()
