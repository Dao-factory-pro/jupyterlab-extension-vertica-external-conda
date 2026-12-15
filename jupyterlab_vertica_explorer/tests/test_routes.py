"""Tests API backend du lot 0."""

import json

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import __version__
from jupyterlab_vertica_explorer.errors import HTTP_STATUS, ExplorerError


async def test_CA_L0_04_health_authentifie(jp_fetch):
    """CA-L0-04 : 200 avec la version quand la session est authentifiee."""
    response = await jp_fetch("vertica-explorer", "api", "health")
    assert response.code == 200
    body = json.loads(response.body)
    assert body["status"] == "ok"
    assert body["version"] == __version__
    # Lot 29 : le serveur annonce ses plafonds au navigateur.
    assert body["limits"] == {
        "previewMaxRows": 100_000,
        "sqlMaxRows": 100_000,
        "statsMaxSampleRows": 10_000_000,
        "loadMaxBytes": 100 * 1024 * 1024,
    }


async def test_CA_L0_04_health_refuse_sans_authentification(jp_fetch, jp_base_url, jp_serverapp):
    """CA-L0-04 : 403 sans session authentifiee (aucun jeton envoye)."""
    from tornado.httpclient import AsyncHTTPClient

    url = f"http://127.0.0.1:{jp_serverapp.port}{jp_base_url}vertica-explorer/api/health"
    with pytest.raises(HTTPClientError) as exc:
        await AsyncHTTPClient().fetch(url, follow_redirects=False)
    assert exc.value.code == 403


def test_modele_erreur():
    err = ExplorerError("AUTH_FAILED", "Echec", "detail")
    assert err.status == 401
    assert err.to_dict() == {"code": "AUTH_FAILED", "message": "Echec", "detail": "detail"}
    assert set(HTTP_STATUS) >= {"INTERNAL", "TIMEOUT", "CANCELLED"}
    with pytest.raises(ValueError):
        ExplorerError("N_IMPORTE_QUOI", "x")
