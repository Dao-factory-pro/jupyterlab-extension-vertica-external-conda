"""Tests de la recherche globale et de la recherche de colonnes (lot 2, EXG-L2-09 et EXG-L2-10)."""

from __future__ import annotations

import json
import pathlib
import re

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import catalog, handlers
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.reserved import RESERVED_WORDS
from jupyterlab_vertica_explorer.stats import build_stats_sql

from .test_catalog import CatalogueData, make_catalog

ROOT = pathlib.Path(__file__).resolve().parents[2]


# ------------------------------------------------------------------ EXG-L2-10 : mots reserves
def test_CA_L2_17_aucun_alias_n_est_un_mot_reserve():
    """CA-L2-17 : la recherche globale utilisait l'alias `schema` (refuse par Vertica reel)."""
    sqls = dict(catalog.ALL_QUERIES)
    sqls["stats"] = build_stats_sql("s", "t", [("a", "int")], 10)[0]
    for nom, sql in sqls.items():
        for alias in re.findall(r"\bAS\s+([A-Za-z_][A-Za-z0-9_]*)", sql):
            assert alias.upper() not in RESERVED_WORDS, (nom, alias)
    # Garde-fou sur le cas reel : les alias de la recherche sont prefixes.


def test_la_liste_python_des_mots_reserves_est_identique_a_celle_de_typescript():
    ts = (ROOT / "src" / "quoting.ts").read_text(encoding="utf-8")
    bloc = re.search(r"RESERVED_WORDS[^=]*=\s*new Set\(\s*\((.*?)\)\.split\(", ts, re.S).group(1)
    mots_ts = set(" ".join(re.findall(r"'([A-Z_ ]+)'", bloc)).split())
    assert mots_ts == set(RESERVED_WORDS)
    assert "SCHEMA" in RESERVED_WORDS


# ------------------------------------------------------------------ recherche globale
async def test_recherche_globale_mappe_schema_nom_et_kind():
    donnees = CatalogueData(tables=[("public", "clients")], views=[("ventes", "clients_vip")])
    cat, _ = make_catalog(catalogue=donnees)
    res = await cat.search("c", "cli", limit=50)
    assert res["items"] == [
        {"schema": "public", "name": "clients", "kind": "table"},
        {"schema": "ventes", "name": "clients_vip", "kind": "view"},
    ]


# ------------------------------------------------------------------ recherche de colonnes
DONNEES_COLONNES = CatalogueData(
    schemas=[("public", False)],
    tables=[("public", "clients")],
    views=[("public", "vue_clients")],
    columns=[("public", "clients", "nom", "varchar(80)", True, 2)],
    view_columns=[("public", "vue_clients", "nom", "varchar(80)", 2)],
)


async def test_CA_L2_16_recherche_de_colonnes_tables_et_vues():
    cat, _ = make_catalog(catalogue=DONNEES_COLONNES)
    res = await cat.search_columns("c", "nom", limit=200, schema="public")
    assert res["items"][0] == {
        "schema": "public",
        "object": "clients",
        "kind": "table",
        "column": "nom",
        "type": "varchar(80)",
        "position": 2,
    }
    assert res["items"][1]["kind"] == "view"
    assert len(res["items"]) == 2


async def test_CA_L2_16_schema_restreint_systeme_et_limites():
    cat, _ = make_catalog(catalogue=DONNEES_COLONNES)
    res = await cat.search_columns("c", "nom", schema="public", include_system=True, limit=5)
    assert len(res["items"]) == 2
    with pytest.raises(ExplorerError) as exc:
        await cat.search_columns("c", "n")  # 1 caractere
    assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError) as exc:
        await cat.search_columns("c", "nom", limit=catalog.MAX_PAGE_SIZE + 1)
    assert exc.value.code == "LIMIT_EXCEEDED"
    with pytest.raises(ExplorerError) as exc:
        await cat.search_columns("c", "nom", schema="absent")
    assert exc.value.code == "OBJECT_NOT_FOUND"


async def test_CA_L2_16_le_motif_est_un_parametre_lie_jamais_du_sql():
    cat, ex = make_catalog(catalogue=DONNEES_COLONNES)
    res = await cat.search_columns("c", "100%'; DROP TABLE t;--")
    assert res["items"] == []
    assert all("DROP" not in sql and "100%" not in sql for sql in ex.sql)


# ------------------------------------------------------------------ API
@pytest.fixture
def api(jp_web_app):
    cat, _ = make_catalog(catalogue=DONNEES_COLONNES)
    state = handlers.ExplorerState()
    state.catalog = cat
    handlers.setup_route_handlers(jp_web_app, state)


async def get(jp_fetch, **params):
    r = await jp_fetch("vertica-explorer", "api", "columns", "search", params=params)
    return json.loads(r.body)


async def test_api_columns_search(jp_fetch, api):
    body = await get(jp_fetch, connection="c", q="nom", schema="public", limit="10")
    assert [i["object"] for i in body["items"]] == ["clients", "vue_clients"]
    for params, code in [
        ({"connection": "c", "q": "n"}, 400),
        ({"q": "nom"}, 400),  # connection manquante
        ({"connection": "c", "q": "nom", "limit": "abc"}, 400),
        ({"connection": "c", "q": "nom", "schema": "absent"}, 404),
    ]:
        with pytest.raises(HTTPClientError) as exc:
            await get(jp_fetch, **params)
        assert exc.value.code == code, params
