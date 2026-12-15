"""Fichier de connexions au format VerticaPy (lot 1, CA-L1-14 a CA-L1-18, EXG-L1-11 a 15)."""

from __future__ import annotations

import logging
import os
import pathlib

import pytest

from jupyterlab_vertica_explorer import connection_file as cf
from jupyterlab_vertica_explorer.connections import ConnectionManager, default_lister
from jupyterlab_vertica_explorer.errors import ExplorerError

from .fakes import FakeConnector

# Valeurs manifestement fictives (AGENTS.md : jamais de secret, meme factice realiste).
FULL_FILE = """\
[VERTICAPY_AUTO_CONNECTION]
host = auto
[prod]
host = db.example.test
port = 5434
user = alice
password = pw-fictif
database = vdb
ssl = yes
autocommit = false
connection_load_balance = T
use_prepared_statements = no
connection_timeout = 12
kerberosservicename = vertica
kerberoshostname = db-kerberos.example.test
oauth_config = {'client_id': 'id-fictif', 'tls_verify': False}
oauth_access_token = jeton-fictif
backup_server_node = ['b1.example.test:5433', 'b2.example.test']
tlsmode = verify-full
vp_test_label = ignore-moi
[Autre Connexion]
Server = autre.example.test
UID = bob
PWD = pw-fictif-2
[defauts]
database = vdb
[par-env]
host = db.example.test
env = true
user = VEXP_TEST_USER
password = VEXP_TEST_PASSWORD
"""


@pytest.fixture
def fichier(tmp_path: pathlib.Path, monkeypatch) -> pathlib.Path:
    path = tmp_path / "connections.verticapy"
    path.write_text(FULL_FILE, encoding="utf-8")
    path.chmod(0o600)
    monkeypatch.setenv(cf.ENV_VARIABLE, str(path))
    return path


def test_CA_L1_16_sections_triees_sans_la_connexion_automatique(fichier):
    assert set(cf.available_connections()) == {"prod", "Autre Connexion", "defauts", "par-env"}
    assert cf.AUTO_CONNECTION not in cf.available_connections()
    # le gestionnaire expose la liste triee (EXG-L1-01)
    assert default_lister() == cf.available_connections()
    manager = ConnectionManager(connector=FakeConnector([]), lister=default_lister)
    assert manager.list_connections() == sorted(cf.available_connections())


def test_CA_L1_14_conversions_des_options(fichier):
    dsn = cf.read_dsn("prod")
    assert dsn["host"] == "db.example.test"
    assert dsn["port"] == 5434 and dsn["connection_timeout"] == 12
    assert dsn["user"] == "alice" and dsn["password"] == "pw-fictif"
    assert dsn["ssl"] is True and dsn["autocommit"] is False
    assert dsn["connection_load_balance"] is True and dsn["use_prepared_statements"] is False
    assert dsn["kerberos_service_name"] == "vertica"
    assert dsn["kerberos_host_name"] == "db-kerberos.example.test"
    assert dsn["oauth_config"] == {"client_id": "id-fictif", "tls_verify": False}
    assert dsn["oauth_access_token"] == "jeton-fictif"
    assert dsn["backup_server_node"] == ["b1.example.test:5433", "b2.example.test"]
    assert dsn["tlsmode"] == "verify-full"  # option inconnue : passee telle quelle
    assert dsn["label"] == "ignore-moi"  # prefixe vp_test_ retire
    assert dsn["unicode_error"] == "ignore" and dsn["session_label"].startswith(
        "jupyterlab-vertica-explorer-"
    )
    assert "kerberosservicename" not in dsn and "vp_test_label" not in dsn


def test_CA_L1_14_alias_et_valeurs_par_defaut(fichier):
    autre = cf.read_dsn("Autre Connexion")
    assert autre["host"] == "autre.example.test"
    assert autre["user"] == "bob" and autre["password"] == "pw-fictif-2"
    assert autre["port"] == 5433  # defaut
    defauts = cf.read_dsn("defauts")
    assert defauts["user"] == "dbadmin" and defauts["port"] == 5433
    assert defauts["database"] == "vdb"


def test_CA_L1_14_backup_server_node_sans_execution_de_code(fichier, tmp_path):
    marque = tmp_path / "execute"
    piege = f"__import__('pathlib').Path({str(marque)!r}).write_text('x')"
    fichier.write_text(
        f"[x]\nhost = h\nbackup_server_node = {piege}\noauth_config = {piege}\n", encoding="utf-8"
    )
    with pytest.raises(cf.ConnectionConfigError):
        cf.read_dsn("x")  # oauth_config n'est pas un litteral : refuse sans rien executer
    assert not marque.exists()
    fichier.write_text(f"[x]\nhost = h\nbackup_server_node = {piege}\n", encoding="utf-8")
    cf.read_dsn("x")
    assert not marque.exists()  # lu comme texte, jamais evalue
    fichier.write_text("[x]\nbackup_server_node = a:1, b:2\n", encoding="utf-8")
    assert cf.read_dsn("x")["backup_server_node"] == ["a:1", "b:2"]


def test_CA_L1_16_section_inconnue_et_fichier_invalide(fichier, caplog):
    with pytest.raises(cf.ConnectionConfigError):
        cf.read_dsn("absente")
    manager = ConnectionManager(connector=FakeConnector(["prod"]), lister=default_lister)
    with pytest.raises(ExplorerError) as exc:
        manager.get_session("absente")
    assert exc.value.code == "CONNECTION_NOT_FOUND"
    fichier.write_text("pas une section\npassword = pw-fictif\n", encoding="utf-8")
    with caplog.at_level(logging.DEBUG), pytest.raises(cf.ConnectionConfigError) as bad:
        cf.available_connections()
    assert "pw-fictif" not in str(bad.value)
    err = ConnectionManager(connector=FakeConnector([]), lister=default_lister)
    with pytest.raises(ExplorerError) as listed:
        err.list_connections()
    assert listed.value.code == "INTERNAL" and "pw-fictif" not in listed.value.to_json()
    assert "pw-fictif" not in caplog.text


def test_CA_L1_17_identifiants_lus_dans_les_variables_d_environnement(fichier, monkeypatch):
    monkeypatch.setenv("VEXP_TEST_USER", "carol")
    monkeypatch.setenv("VEXP_TEST_PASSWORD", "pw-env-fictif")
    dsn = cf.read_dsn("par-env")
    assert dsn["user"] == "carol" and dsn["password"] == "pw-env-fictif"
    assert "env" not in dsn
    monkeypatch.delenv("VEXP_TEST_PASSWORD")
    with pytest.raises(cf.ConnectionConfigError) as exc:
        cf.read_dsn("par-env")
    assert "VEXP_TEST_PASSWORD" in str(exc.value) and "carol" not in str(exc.value)
    # Dans la file d'ouverture, l'echec devient CONNECTION_FAILED sans valeur de secret.
    connector = FakeConnector(["par-env"])
    manager = ConnectionManager(
        connector=lambda name: cf.vertica_connection(name), lister=connector.lister
    )
    with pytest.raises(ExplorerError) as failed:
        manager.get_session("par-env")
    assert failed.value.code == "CONNECTION_FAILED"
    assert "pw-env-fictif" not in failed.value.to_json() and "carol" not in failed.value.to_json()


def test_CA_L1_15_emplacement_du_fichier(tmp_path, monkeypatch):
    home = tmp_path / "maison"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv(cf.ENV_VARIABLE, raising=False)
    default = home / ".vertica" / "connections.verticapy"
    assert cf.get_connection_file() == str(default)
    # fichier absent : liste vide, et rien n'est cree (ni fichier ni dossier)
    assert cf.available_connections() == []
    assert not (home / ".vertica").exists()
    # la variable d'environnement n'est prise que si le fichier existe
    monkeypatch.setenv(cf.ENV_VARIABLE, str(tmp_path / "inexistant"))
    assert cf.get_connection_file() == str(default)
    perso = tmp_path / "perso.verticapy"
    perso.write_text("[a]\nhost = h\n", encoding="utf-8")
    monkeypatch.setenv(cf.ENV_VARIABLE, str(perso))
    assert cf.get_connection_file() == str(perso)
    assert cf.available_connections() == ["a"]


def test_CA_L1_15_chemins_refuses(tmp_path, monkeypatch):
    cible = tmp_path / "vrai.verticapy"
    cible.write_text("[a]\nhost = h\n", encoding="utf-8")
    lien = tmp_path / "lien.verticapy"
    lien.symlink_to(cible)
    monkeypatch.setenv(cf.ENV_VARIABLE, str(lien))
    with pytest.raises(cf.ConnectionConfigError, match="lien symbolique"):
        cf.get_connection_file()
    (tmp_path / "x").mkdir()
    monkeypatch.setenv(cf.ENV_VARIABLE, str(tmp_path / "x" / ".." / "vrai.verticapy"))
    with pytest.raises(cf.ConnectionConfigError, match="remontée"):
        cf.get_connection_file()
    for restreint in ("/etc/hostname", "/usr/bin/env"):
        if os.path.exists(restreint):
            monkeypatch.setenv(cf.ENV_VARIABLE, restreint)
            with pytest.raises(cf.ConnectionConfigError, match="emplacement système"):
                cf.get_connection_file()


def test_CA_L1_15_le_fichier_n_est_jamais_modifie(fichier):
    avant = (fichier.read_bytes(), fichier.stat().st_mtime_ns)
    cf.available_connections()
    cf.read_dsn("prod")
    assert (fichier.read_bytes(), fichier.stat().st_mtime_ns) == avant


def test_CA_L1_15_fichier_lisible_par_d_autres_signale_sans_son_contenu(fichier, caplog):
    fichier.chmod(0o644)
    with caplog.at_level(logging.WARNING, logger="jupyterlab_vertica_explorer"):
        cf.available_connections()
    assert "accessible à d'autres utilisateurs" in caplog.text
    assert "pw-fictif" not in caplog.text and "db.example.test" not in caplog.text


def test_CA_L1_18_parite_avec_verticapy(fichier):
    """Memes conversions que `verticapy.connection.read_dsn` (hors session_label, backup)."""
    verticapy_read = pytest.importorskip("verticapy.connection.read").read_dsn
    dsn = str(fichier)  # chemin explicite : VerticaPy 1.1.1 ne sait pas relire VERTICAPY_CONNECTION
    # `backup_server_node` est lu par exec() dans VerticaPy (chaine) : volontairement different ici.
    sans_backup = FULL_FILE.replace(
        "backup_server_node = ['b1.example.test:5433', 'b2.example.test']\n", ""
    )
    fichier.write_text(sans_backup, encoding="utf-8")
    for section in ("prod", "Autre Connexion", "defauts"):
        ours = cf.read_dsn(section)
        theirs = verticapy_read(section, dsn)
        for d in (ours, theirs):
            d.pop("session_label")
        assert ours == theirs, section
    os.environ["VEXP_TEST_USER"], os.environ["VEXP_TEST_PASSWORD"] = "u-fictif", "p-fictif"
    try:
        for d in (cf.read_dsn("par-env"), verticapy_read("par-env", dsn)):
            assert d["user"] == "u-fictif" and d["password"] == "p-fictif"
    finally:
        del os.environ["VEXP_TEST_USER"], os.environ["VEXP_TEST_PASSWORD"]


def test_avis_vertica_ne_polluent_pas_les_journaux(caplog):
    """Un avis (ex. 3791) n'est plus emis par le pilote : ni warning, ni journal d'avertissement."""
    import logging
    import warnings
    from types import SimpleNamespace

    from vertica_python.vertica import messages
    from vertica_python.vertica.connection import Connection

    from jupyterlab_vertica_explorer.connection_file import quiet_notices

    conn = SimpleNamespace(_logger=logging.getLogger("vertica_test_avis"))
    quiet_notices(conn)
    notice = messages.NoticeResponse(b"SWARNING\x00C3791\x00Mrelation does not exist\x00\x00")
    with warnings.catch_warnings(record=True) as seen, caplog.at_level(logging.DEBUG):
        warnings.simplefilter("always")
        Connection.handle_asynchronous_message(conn, notice)  # type: ignore[arg-type]
    assert seen == []
    assert not [r for r in caplog.records if r.levelno >= logging.WARNING]
