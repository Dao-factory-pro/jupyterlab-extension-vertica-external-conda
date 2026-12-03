"""Tests du lot 5 : generation de SELECT (unitaires et API).

Le test sur Vertica reel est dans test_integration_select.py.
"""

from __future__ import annotations

import json

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.sqlgen import build_select, validate_limit

from .test_catalog import data_pour, make_catalog

EXEMPLE = 'SELECT\n    "id",\n    "nom"\nFROM "public"."clients"\nLIMIT 100'


def responder_pour(colonnes_par_objet):
    """Donnees du catalogue pour ``{(schema, nom): [colonnes]}`` (types entiers, nullables)."""
    return data_pour(
        {
            k: [(c, "int", True, i + 1) for i, c in enumerate(v)]
            for k, v in colonnes_par_objet.items()
        }
    )


CLIENTS = {("public", "clients"): ["id", "nom", "ville"]}


async def test_CA_L5_01_exemple_de_la_fiche():
    """CA-L5-01 : format exact (une colonne par ligne, indentation de 4, LIMIT)."""
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    res = await cat.select_sql("c", "public", "clients", ["id", "nom"], 100)
    assert res == {"sql": EXEMPLE}


def test_CA_L5_01_build_select_formats():
    assert build_select("s", "t", ["a"], None) == 'SELECT\n    "a"\nFROM "s"."t"'
    assert build_select("s", "t", ["a", "b"], 5).splitlines() == [
        "SELECT",
        '    "a",',
        '    "b"',
        'FROM "s"."t"',
        "LIMIT 5",
    ]


async def test_CA_L5_02_toutes_les_colonnes_dans_l_ordre_de_position():
    """CA-L5-02 : columns vide = toutes, listees explicitement ; l'ordre demande est ignore."""
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    tout = await cat.select_sql("c", "public", "clients", [], 10)
    assert tout["sql"].splitlines()[1:4] == ['    "id",', '    "nom",', '    "ville"']
    desordre = await cat.select_sql("c", "public", "clients", ["ville", "id"], 10)
    assert desordre["sql"].splitlines()[1:3] == ['    "id",', '    "ville"']


async def test_CA_L5_03_colonne_inconnue_ou_objet_inconnu():
    """CA-L5-03 : colonne inexistante -> INVALID_REQUEST ; objet inexistant -> OBJECT_NOT_FOUND."""
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    with pytest.raises(ExplorerError) as exc:
        await cat.select_sql("c", "public", "clients", ["id", "absente"], 10)
    assert exc.value.code == "INVALID_REQUEST" and exc.value.status == 400
    with pytest.raises(ExplorerError) as exc:
        await cat.select_sql("c", "public", "absent", [], 10)
    assert exc.value.code == "OBJECT_NOT_FOUND"


async def test_CA_L5_04_identifiants_difficiles_quotes():
    """CA-L5-04 : `Mes Clients` et `col"x` sont quotes et echappes."""
    cat, _ = make_catalog(catalogue=responder_pour({("public", "Mes Clients"): ['col"x', "id"]}))
    res = await cat.select_sql("c", "public", "Mes Clients", ['col"x'], 1)
    assert res["sql"] == 'SELECT\n    "col""x"\nFROM "public"."Mes Clients"\nLIMIT 1'


@pytest.mark.parametrize("mauvais", [0, -1, 1.5, 100.0, "10", True, [1]])
def test_CA_L5_05_limite_invalide(mauvais):
    """CA-L5-05 : 0, negatif, non entier (ou autre type) -> INVALID_REQUEST."""
    with pytest.raises(ExplorerError) as exc:
        validate_limit(mauvais)
    assert exc.value.code == "INVALID_REQUEST"


async def test_CA_L5_05_limite_null_supprime_la_ligne_limit():
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    res = await cat.select_sql("c", "public", "clients", ["id"], None)
    assert "LIMIT" not in res["sql"]
    assert validate_limit(1) == 1


async def test_CA_L5_11_deterministe():
    """CA-L5-11 : deux appels identiques, meme texte."""
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    a = await cat.select_sql("c", "public", "clients", ["nom", "id"], 7)
    b = await cat.select_sql("c", "public", "clients", ["nom", "id"], 7)
    assert a == b


# ---------------------------------------------------------------- API
@pytest.fixture
def api(jp_web_app):
    cat, _ = make_catalog(catalogue=responder_pour(CLIENTS))
    state = handlers.ExplorerState()
    state.catalog = cat
    handlers.setup_route_handlers(jp_web_app, state)


async def post(jp_fetch, body):
    raw = body if isinstance(body, str) else json.dumps(body)
    return await jp_fetch("vertica-explorer", "api", "sql", "select", method="POST", body=raw)


async def test_CA_L5_01_api_exemple(jp_fetch, api):
    r = await post(
        jp_fetch,
        {
            "connection": "C",
            "schema": "public",
            "object": "clients",
            "columns": ["id", "nom"],
            "limit": 100,
        },
    )
    assert json.loads(r.body) == {"sql": EXEMPLE}


async def test_api_select_erreurs(jp_fetch, api):
    base = {"connection": "C", "schema": "public", "object": "clients"}
    cas = [
        ({**base, "columns": ["absente"], "limit": 1}, 400),  # CA-L5-03
        ({**base, "limit": 0}, 400),  # CA-L5-05
        ({**base, "limit": 2.5}, 400),
        ({**base, "columns": "id"}, 400),
        ({"schema": "public", "object": "clients"}, 400),  # connection manquante
        ("pas du json", 400),
        ({**base, "object": "absent"}, 404),
    ]
    for body, code in cas:
        with pytest.raises(HTTPClientError) as exc:
            await post(jp_fetch, body)
        assert exc.value.code == code, body


async def test_api_select_sans_limite(jp_fetch, api):
    base = {"connection": "C", "schema": "public", "object": "clients", "limit": None}
    r = await post(jp_fetch, base)
    assert "LIMIT" not in json.loads(r.body)["sql"]
