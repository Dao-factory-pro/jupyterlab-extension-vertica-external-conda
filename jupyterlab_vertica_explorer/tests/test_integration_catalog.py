"""Tests d'integration du lot 2 sur un Vertica reel.

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
La fixture cree un schema temporaire `vexp_test_<aleatoire>` avec une connexion *distincte*
(non lecture seule, ouverte par le fichier de connexions) et le supprime en fin de session.
Si le droit de creation manque, les tests sont ignores avec un message explicite (Q-17).
"""

from __future__ import annotations

import pytest

from jupyterlab_vertica_explorer.errors import ExplorerError

from .integration_fixtures import DIFFICULT, PAGE

pytestmark = pytest.mark.integration


async def test_CA_L2_01_schemas_et_schemas_systeme(vertica_connection_name, cat, fixture_schema):
    """CA-L2-01 : schema de test present ; v_catalog exclu sauf includeSystem."""
    names = [s["name"] for s in (await cat.schemas(vertica_connection_name))["schemas"]]
    assert fixture_schema in names and "v_catalog" not in names
    names = [s["name"] for s in (await cat.schemas(vertica_connection_name, True))["schemas"]]
    assert "v_catalog" in names


async def test_CA_L2_02_tables_et_vues_avec_kind(vertica_connection_name, cat, fixture_schema):
    """CA-L2-02."""
    res = await cat.objects(vertica_connection_name, fixture_schema)
    kinds = {i["name"]: i["kind"] for i in res["items"]}
    assert kinds["types_varies"] == "table" and kinds["vue_types"] == "view"


async def test_CA_L2_03_pagination_reelle(vertica_connection_name, cat, fixture_schema):
    """CA-L2-03 : plus de PAGE objets, trois appels, hasMore vrai puis faux."""
    schema, vus, flags = fixture_schema + "_page", [], []
    for offset in (0, PAGE, 2 * PAGE):
        page = await cat.objects(vertica_connection_name, schema, offset=offset, limit=PAGE)
        vus += [i["name"] for i in page["items"]]
        flags.append(page["hasMore"])
    assert flags == [True, True, False]
    assert len(vus) == len(set(vus)) == PAGE * 2 + 50


async def test_CA_L2_04_filtre_q_insensible_a_la_casse(
    vertica_connection_name, cat, fixture_schema
):
    """CA-L2-04 : tous les objets dont le nom contient `types`, quelle que soit la casse.

    La fixture contient la table `types_varies` ET la vue `vue_types` : les deux correspondent
    (la fiche dit « les objets dont le nom contient la sous-chaine »).
    """
    res = await cat.objects(vertica_connection_name, fixture_schema, q="TYPES")
    assert {i["name"] for i in res["items"]} == {"types_varies", "vue_types"}
    tables = await cat.objects(vertica_connection_name, fixture_schema, q="TYPES", kind="table")
    assert {i["name"] for i in tables["items"]} == {"types_varies"}


async def test_CA_L2_05_colonnes_types_varies(vertica_connection_name, cat, fixture_schema):
    """CA-L2-05 : nom, type lisible, nullabilite, ordre."""
    cols = (await cat.columns(vertica_connection_name, fixture_schema, "types_varies"))["columns"]
    assert [c["name"] for c in cols] == ["id", "nom", "montant", "jour", "ts", "ok", "bin"]
    by = {c["name"]: c for c in cols}
    assert by["id"]["nullable"] is False and by["nom"]["nullable"] is True
    assert by["nom"]["type"].lower().replace(" ", "") == "varchar(80)"
    assert by["montant"]["type"].lower().replace(" ", "") == "numeric(18,3)"
    assert [c["position"] for c in cols] == sorted(c["position"] for c in cols)


async def test_CA_L2_06_colonnes_de_vue(vertica_connection_name, cat, fixture_schema):
    """CA-L2-06."""
    cols = (await cat.columns(vertica_connection_name, fixture_schema, "vue_types"))["columns"]
    assert [c["name"] for c in cols] == ["id", "nom"]
    assert all(set(c) == {"name", "type", "nullable", "position"} for c in cols)


async def test_CA_L2_07_table_large(vertica_connection_name, cat, fixture_schema):
    """CA-L2-07 : > 200 colonnes renvoyees entierement."""
    cols = (await cat.columns(vertica_connection_name, fixture_schema, "large"))["columns"]
    assert len(cols) == 250


async def test_CA_L2_09_inexistants(vertica_connection_name, cat, fixture_schema):
    """CA-L2-09."""
    with pytest.raises(ExplorerError) as exc:
        await cat.objects(vertica_connection_name, "schema_qui_n_existe_pas")
    assert exc.value.code == "OBJECT_NOT_FOUND"
    with pytest.raises(ExplorerError) as exc:
        await cat.columns(vertica_connection_name, fixture_schema, "absent")
    assert exc.value.code == "OBJECT_NOT_FOUND"


async def test_CA_L2_12_noms_difficiles(vertica_connection_name, cat, fixture_schema):
    """CA-L2-12 : espace, majuscules, guillemet, mot reserve, accent, listes tels quels."""
    names = {
        i["name"] for i in (await cat.objects(vertica_connection_name, fixture_schema))["items"]
    }
    assert set(DIFFICULT) <= names
    cols = await cat.columns(vertica_connection_name, fixture_schema, 'guil"lemet')
    assert cols["columns"][0]["name"] == "x"


async def test_CA_L2_13_caracteres_speciaux_litteraux(vertica_connection_name, cat, fixture_schema):
    """CA-L2-13 : `100%` ne correspond qu'aux noms contenant litteralement `100%`."""
    res = await cat.objects(vertica_connection_name, fixture_schema, q="100%")
    assert {i["name"] for i in res["items"]} == {"100%_pur"}
    res = await cat.objects(vertica_connection_name, fixture_schema, q="_")
    assert all("_" in i["name"] for i in res["items"])


async def test_CA_L2_15_recherche_globale_sur_vertica_reel(
    vertica_connection_name, cat, fixture_schema
):
    """CA-L2-15 : la recherche globale s'execute (regression : alias `schema` reserve)."""
    res = await cat.search(vertica_connection_name, "TYPES", limit=200)
    trouves = {(i["schema"], i["name"], i["kind"]) for i in res["items"]}
    assert (fixture_schema, "types_varies", "table") in trouves
    assert (fixture_schema, "vue_types", "view") in trouves
    assert all(i["schema"] != "v_catalog" for i in res["items"])


async def test_CA_L2_16_recherche_de_colonnes_sur_vertica_reel(
    vertica_connection_name, cat, fixture_schema
):
    """CA-L2-16 : colonne de table et de vue, insensible a la casse, schema, plafond, litteral."""
    # `nom` existe dans la table `types_varies` ET dans la vue `vue_types` (id, nom) ; `montant`
    # seulement dans la table (RESULTATS-TI C6 : l'attendu precedent contredisait la fixture).
    res = await cat.search_columns(vertica_connection_name, "NOM", schema=fixture_schema)
    par_objet = {(i["object"], i["kind"]) for i in res["items"] if i["column"] == "nom"}
    assert ("types_varies", "table") in par_objet and ("vue_types", "view") in par_objet
    montant = await cat.search_columns(vertica_connection_name, "MONTANT", schema=fixture_schema)
    assert {(i["object"], i["kind"]) for i in montant["items"]} == {("types_varies", "table")}
    assert all(i["schema"] == fixture_schema for i in res["items"])
    un = await cat.search_columns(vertica_connection_name, "mont", schema=fixture_schema, limit=1)
    assert len(un["items"]) == 1
    litteral = await cat.search_columns(vertica_connection_name, "100%", schema=fixture_schema)
    assert litteral["items"] == []
    with pytest.raises(ExplorerError) as exc:
        await cat.search_columns(vertica_connection_name, "m")
    assert exc.value.code == "INVALID_REQUEST"


async def test_CA_L2_19_fiche_d_objet_sur_vertica_reel(
    vertica_connection_name, cat, fixture_schema
):
    """CA-L2-19 : type et date de creation d'une table et d'une vue reelles."""
    table = await cat.object_info(vertica_connection_name, fixture_schema, "types_varies")
    assert table["kind"] == "table" and table["temporary"] is False and table["createdAt"]
    vue = await cat.object_info(vertica_connection_name, fixture_schema, "vue_types")
    assert vue["kind"] == "view" and vue["temporary"] is False and vue["createdAt"]
