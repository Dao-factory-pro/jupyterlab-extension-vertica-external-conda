"""Tests API du lot 1 (handlers + service simule)."""

from __future__ import annotations

import json
import pathlib
import re

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.connections import ConnectionManager

from .fakes import FakeConnector


async def post(jp_fetch, *parts):
    return await jp_fetch("vertica-explorer", "api", *parts, method="POST", body="")


PKG = pathlib.Path(handlers.__file__).parent


@pytest.fixture
def fake(jp_web_app):
    connector = FakeConnector(["prod", "dev"])
    manager = ConnectionManager(connector, connector.lister)
    handlers.setup_route_handlers(jp_web_app, handlers.ExplorerState(manager))
    return connector, manager


async def test_CA_L1_01_api_connections(jp_fetch, fake):
    r = await jp_fetch("vertica-explorer", "api", "connections")
    assert json.loads(r.body) == {"connections": ["dev", "prod"]}


async def test_CA_L1_03_api_test_renvoie_version_base_utilisateur(jp_fetch, fake):
    """CA-L1-03 (service simule ; le reel est dans test_integration.py)."""
    r = await jp_fetch(
        "vertica-explorer", "api", "connections", "dev", "test", method="POST", body=""
    )
    body = json.loads(r.body)
    assert set(body) == {"version", "database", "user"} and all(body.values())


async def test_CA_L1_04_api_nom_inconnu_404(jp_fetch, fake):
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer", "api", "connections", "nope", "test", method="POST", body=""
        )
    assert exc.value.code == 404
    assert json.loads(exc.value.response.body)["code"] == "CONNECTION_NOT_FOUND"


async def test_CA_L1_05_api_auth_failed_401(jp_fetch, fake):
    connector, _ = fake
    connector.error = RuntimeError("Authentication failed")
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer", "api", "connections", "dev", "test", method="POST", body=""
        )
    assert exc.value.code == 401
    assert json.loads(exc.value.response.body)["code"] == "AUTH_FAILED"


async def test_CA_L1_08_api_close_puis_reouverture(jp_fetch, fake):
    connector, _ = fake
    url = ("vertica-explorer", "api", "connections", "dev")
    await jp_fetch(*url, "test", method="POST", body="")
    r = await jp_fetch(*url, "close", method="POST", body="")
    assert json.loads(r.body) == {"closed": True}
    assert connector.opened[0].closed
    await jp_fetch(*url, "test", method="POST", body="")
    assert len(connector.opened) == 2


async def test_api_cancel_execution_inconnue_404(jp_fetch, fake):
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer", "api", "executions", "inconnue", "cancel", method="POST", body=""
        )
    assert exc.value.code == 404


def test_CA_L1_02_seul_connection_file_designe_le_fichier_de_connexions():
    """CA-L1-02 : test d'architecture (EXG-L1-02, D-48)."""
    fichier = re.compile(r"connections\.verticapy|\.vertica[/\\\"']|VERTICAPY_CONNECTION", re.I)
    odbc = re.compile(r"odbc\.ini", re.I)
    importe_verticapy = re.compile(r"^\s*(import|from)\s+verticapy\b", re.M)
    for chemin in PKG.glob("*.py"):
        texte = chemin.read_text(encoding="utf-8")
        assert not odbc.search(texte), chemin.name
        assert not importe_verticapy.search(texte), chemin.name
        if chemin.name != "connection_file.py":
            assert not fichier.search(texte), chemin.name


async def test_auth_failed_journal_sans_trace(jp_fetch, fake, caplog):
    """Ticket Kerberos absent = cas normal : une ligne de journal, ni trace ni detail (D-130)."""
    import logging

    connector, _ = fake
    connector.error = RuntimeError("Kerberos authGSSClientStep GSS error: No Kerberos credentials")
    with caplog.at_level(logging.DEBUG), pytest.raises(HTTPClientError):
        await jp_fetch(
            "vertica-explorer", "api", "connections", "dev", "test", method="POST", body=""
        )
    ours = [r for r in caplog.records if r.name == "jupyterlab_vertica_explorer"]
    assert not [r for r in ours if r.levelno >= logging.WARNING]
    assert not [r for r in caplog.records if r.exc_info or r.name.startswith("tornado.app")]
    assert not [r for r in caplog.records if "GSS" in r.getMessage()]
