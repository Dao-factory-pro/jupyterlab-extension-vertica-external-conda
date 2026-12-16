"""Tests de la fiche d'un objet : type, table temporaire, date de creation (EXG-L2-11)."""

from __future__ import annotations

import datetime as dt
import json

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import catalog, handlers
from jupyterlab_vertica_explorer.errors import ExplorerError

from .test_catalog import CatalogueData, make_catalog

CREATION = dt.datetime(2026, 3, 4, 5, 6, 7, tzinfo=dt.UTC)


DONNEES = CatalogueData(
    schemas=[("s", False)],
    tables=[("s", "t"), ("s", "tmp")],
    views=[("s", "v")],
    columns=[],
    view_columns=[],
)


def responder(sql, params):
    nom = params[1] if params else None
    if sql == catalog.SQL_INFO_TABLE:
        return [(nom == "tmp", CREATION)]
    if sql == catalog.SQL_INFO_VIEW:
        return [(None,)]
    raise AssertionError(sql)


async def test_CA_L2_18_table_table_temporaire_et_vue():
    cat, ex = make_catalog(responder, catalogue=DONNEES)
    assert await cat.object_info("c", "s", "t") == {
        "kind": "table",
        "temporary": False,
        "createdAt": "2026-03-04T05:06:07+00:00",
    }
    assert (await cat.object_info("c", "s", "tmp"))["temporary"] is True
    assert await cat.object_info("c", "s", "v") == {
        "kind": "view",
        "temporary": False,
        "createdAt": None,
    }
    assert ex.calls[-1][1] == ("s", "v")


async def test_CA_L2_18_objet_inconnu():
    cat, _ = make_catalog(responder, catalogue=DONNEES)
    with pytest.raises(ExplorerError) as exc:
        await cat.object_info("c", "s", "absent")
    assert exc.value.code == "OBJECT_NOT_FOUND"


@pytest.fixture
def api(jp_web_app):
    cat, _ = make_catalog(responder, catalogue=DONNEES)
    state = handlers.ExplorerState()
    state.catalog = cat
    handlers.setup_route_handlers(jp_web_app, state)


async def get(jp_fetch, **params):
    r = await jp_fetch("vertica-explorer", "api", "objects", "info", params=params)
    return json.loads(r.body)


async def test_CA_L2_18_api(jp_fetch, api):
    body = await get(jp_fetch, connection="c", schema="s", object="tmp")
    assert body["kind"] == "table" and body["temporary"] is True
    for params, code in [
        ({"connection": "c", "schema": "s"}, 400),
        ({"connection": "c", "schema": "s", "object": "absent"}, 404),
    ]:
        with pytest.raises(HTTPClientError) as exc:
            await get(jp_fetch, **params)
        assert exc.value.code == code, params


def responder_vue(sql, params):
    if sql == catalog.SQL_VIEW_DEFINITION:
        return [("SELECT a FROM s.t",)]
    raise AssertionError(sql)


async def test_D137_code_d_une_vue():
    cat, ex = make_catalog(responder_vue, catalogue=DONNEES)
    out = await cat.view_definition("c", "s", "v")
    assert out == {"definition": "SELECT a FROM s.t", "truncated": False}
    assert ex.calls[-1][1] == ("s", "v")  # paramètres liés, jamais concaténés


async def test_D137_code_refuse_pour_une_table_et_un_objet_inconnu():
    cat, _ = make_catalog(responder_vue, catalogue=DONNEES)
    with pytest.raises(ExplorerError) as exc:
        await cat.view_definition("c", "s", "t")
    assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError) as exc2:
        await cat.view_definition("c", "s", "absent")
    assert exc2.value.code == "OBJECT_NOT_FOUND"
