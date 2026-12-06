"""Tests du lot 19 : taille estimee du cache du catalogue (menu « État du catalogue »)."""

from __future__ import annotations

import json

import pytest

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.memsize import deep_size

from .test_catalog import data_pour, make_catalog


def colonnes(n):
    return [(f"col_{i:05d}", "varchar(80)", True, i + 1) for i in range(n)]


async def test_CA_L19_01_la_taille_n_est_donnee_qu_a_la_demande():
    cat, _ = make_catalog()
    assert "sizeBytes" not in cat.status("c", with_size=True)  # cache absent : rien a mesurer
    await cat.columns("c", "public", "clients")
    assert "sizeBytes" not in cat.status("c")
    mesure = cat.status("c", with_size=True)
    assert isinstance(mesure["sizeBytes"], int) and mesure["sizeBytes"] > 0
    assert mesure["counts"] == cat.status("c")["counts"]  # les effectifs restent donnes


async def test_CA_L19_02_la_taille_suit_le_nombre_de_colonnes():
    petit, _ = make_catalog(catalogue=data_pour({("public", "t"): colonnes(100)}))
    grand, _ = make_catalog(catalogue=data_pour({("public", "t"): colonnes(10_000)}))
    await petit.columns("c", "public", "t")
    await grand.columns("c", "public", "t")
    p = petit.status("c", with_size=True)["sizeBytes"]
    g = grand.status("c", with_size=True)["sizeBytes"]
    assert g > 20 * p  # cent fois plus de colonnes : bien plus gros
    par_colonne = g / 10_000
    assert 20 < par_colonne < 300  # ordre de grandeur plausible (octets par colonne, lot 20)


def test_CA_L19_03_chaque_objet_n_est_compte_qu_une_fois():
    partage = "x" * 1000
    une_fois = deep_size([partage])
    assert deep_size([partage, partage, partage]) < une_fois + 3 * 64
    cycle: list = []
    cycle.append(cycle)  # structure circulaire : pas de boucle infinie
    assert deep_size(cycle) > 0


@pytest.fixture
def api(jp_web_app):
    cat, _ = make_catalog()
    state = handlers.ExplorerState()
    state.catalog = cat
    handlers.setup_route_handlers(jp_web_app, state)
    return cat


async def test_CA_L19_04_api_taille_seulement_avec_size_true(jp_fetch, api):
    await api.columns("c", "public", "clients")

    async def statut(**params):
        r = await jp_fetch("vertica-explorer", "api", "connections", "c", "catalog", params=params)
        return json.loads(r.body)

    assert "sizeBytes" not in await statut()
    avec = await statut(size="true")
    assert avec["sizeBytes"] > 0 and avec["counts"]["columns"] == 4
