"""Tests du lot 2 et du cache du catalogue (P-12) : catalogue simule, aucun Vertica reel."""

from __future__ import annotations

import asyncio
import json
import re
from collections import Counter
from dataclasses import dataclass, field

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import catalog, handlers
from jupyterlab_vertica_explorer.catalog import Catalog
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import ExecutionResult
from jupyterlab_vertica_explorer.sqlgen import quote_ident

SCHEMAS = [("public", False), ("v_catalog", True), ("ventes", False)]
TABLES = [("public", "clients"), ("public", "t000"), ("ventes", "commandes")]
VIEWS = [("public", "vclients")]
TABLE_COLUMNS = [
    ("public", "clients", "id", "int", False, 1),
    ("public", "clients", "nom", "varchar(80)", True, 2),
    ("ventes", "commandes", "client_id", "int", True, 1),
    ("v_catalog", "tables", "table_name", "varchar", True, 1),
]
VIEW_COLUMNS = [
    ("public", "vclients", "id", "int", 1),
    ("public", "vclients", "montant", "numeric", 2),
]


@dataclass
class CatalogueData:
    """Contenu simule de v_catalog ; ``gate`` bloque le chargement des colonnes, ``fail_next``
    fait echouer la prochaine requete de chargement donnee."""

    schemas: list = field(default_factory=lambda: list(SCHEMAS))
    tables: list = field(default_factory=lambda: list(TABLES))
    views: list = field(default_factory=lambda: list(VIEWS))
    columns: list = field(default_factory=lambda: list(TABLE_COLUMNS))
    view_columns: list = field(default_factory=lambda: list(VIEW_COLUMNS))
    gate: asyncio.Event | None = None
    fail_next: dict = field(default_factory=dict)

    def rows(self, nom: str) -> list:
        return {
            "SQL_LOAD_SCHEMAS": self.schemas,
            "SQL_LOAD_TABLES": self.tables,
            "SQL_LOAD_VIEWS": self.views,
            "SQL_LOAD_TABLE_COLUMNS": self.columns,
            "SQL_LOAD_VIEW_COLUMNS": self.view_columns,
        }[nom]


LOAD_NAMES = {
    "SQL_LOAD_SCHEMAS",
    "SQL_LOAD_TABLES",
    "SQL_LOAD_VIEWS",
    "SQL_LOAD_TABLE_COLUMNS",
    "SQL_LOAD_VIEW_COLUMNS",
    "SQL_LOAD_TABLES_OF",
    "SQL_LOAD_VIEWS_OF",
    "SQL_LOAD_TABLE_COLUMNS_OF",
    "SQL_LOAD_VIEW_COLUMNS_OF",
}
# Variantes « d'un schema » : meme donnees, filtrees sur le parametre (schema).
OF_NAMES = {
    "SQL_LOAD_TABLES_OF": ("SQL_LOAD_TABLES", 0),
    "SQL_LOAD_VIEWS_OF": ("SQL_LOAD_VIEWS", 0),
    "SQL_LOAD_TABLE_COLUMNS_OF": ("SQL_LOAD_TABLE_COLUMNS", 0),
    "SQL_LOAD_VIEW_COLUMNS_OF": ("SQL_LOAD_VIEW_COLUMNS", 0),
}


class FakeExecutor:
    """Executeur de test : le catalogue vient de ``catalogue`` ; le reste d'un ``responder``."""

    def __init__(self, responder=None, *, catalogue: CatalogueData | None = None):
        self.responder = responder or _aucune_reponse
        self.catalogue = catalogue or CatalogueData()
        self.calls: list[tuple[str, tuple, int]] = []
        self.sql: list[str] = []
        self.params: list[tuple] = []
        self.counts: Counter[str] = Counter()

    async def execute(self, connection, sql, params=None, *, max_rows, timeout, consumer=None, **_):
        self.calls.append((sql, params, max_rows))
        self.sql.append(sql)
        self.params.append(params or ())
        nom = next(
            (n for n in dir(catalog) if n.startswith("SQL_") and getattr(catalog, n) == sql), sql
        )
        self.counts[nom] += 1
        if nom in LOAD_NAMES:
            if nom in self.catalogue.fail_next:
                raise self.catalogue.fail_next.pop(nom)
            if nom == "SQL_LOAD_TABLE_COLUMNS" and self.catalogue.gate is not None:
                await self.catalogue.gate.wait()
            if nom in OF_NAMES:
                base, _ = OF_NAMES[nom]
                schema = params[0]
                rows = [r for r in self.catalogue.rows(base) if r[0] == schema]
            else:
                rows = list(self.catalogue.rows(nom))
        else:
            rows = self.responder(sql, params)
        if consumer is not None:  # comme l'executeur reel : lignes remises par paquets, rien rendu
            consumer(rows[:max_rows])
            return ExecutionResult("x", [], [], truncated=len(rows) > max_rows)
        return ExecutionResult("x", [], rows[:max_rows], truncated=len(rows) > max_rows)


def _aucune_reponse(sql, params):
    """Reponses par defaut hors chargement : la fiche d'un objet (requetes directes)."""
    if sql == catalog.SQL_INFO_TABLE:
        return [(False, "2026-01-02 03:04:05")]
    if sql == catalog.SQL_INFO_VIEW:
        return [("2026-02-03 04:05:06",)]
    raise AssertionError(f"requete inattendue : {sql}")


def make_catalog(responder=None, *, catalogue: CatalogueData | None = None, **kwargs):
    ex = FakeExecutor(responder, catalogue=catalogue)
    return Catalog(ex, **kwargs), ex


def data_pour(colonnes_par_objet: dict, schemas=None) -> CatalogueData:
    """Donnees de catalogue : ``{(schema, nom): [(colonne, type, nullable, position)]}``."""
    tables = sorted(colonnes_par_objet)
    cols = [
        (s, n, c, t, nul, pos)
        for (s, n), liste in colonnes_par_objet.items()
        for c, t, nul, pos in liste
    ]
    schemas_ = schemas or sorted({(s, False) for s, _ in tables})
    return CatalogueData(
        schemas=list(schemas_), tables=tables, views=[], columns=cols, view_columns=[]
    )


class Horloge:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


# ---------------------------------------------------------------- quote_ident
@pytest.mark.parametrize(
    ("brut", "attendu"),
    [('a"b', '"a""b"'), ("Mon Schéma", '"Mon Schéma"'), ("select", '"select"'), ('"', '""""')],
)
def test_CA_L2_11_quote_ident(brut, attendu):
    assert quote_ident(brut) == attendu


def test_CA_L2_14_le_sql_ne_reference_que_v_catalog():
    """CA-L2-14 : toute table/vue lue est dans v_catalog ; pas de LIKE (recherche litterale)."""
    for nom, sql in catalog.ALL_QUERIES.items():
        sources = re.findall(r"\b(?:FROM|JOIN)\s+([A-Za-z_][\w.]*)", sql)
        assert sources, nom
        assert all(s.startswith("v_catalog.") for s in sources), (nom, sources)
        assert " LIKE " not in sql.upper(), nom


# ---------------------------------------------------------------- schemas
async def test_CA_L2_20_droits_sur_les_schemas_dans_la_meme_requete():
    """CA-L2-20 : CREATE = ecriture, USAGE seul = lecture, aucun = aucun ; une seule requete."""
    donnees = CatalogueData(
        schemas=[
            ("public", False, True, True),
            ("ventes", False, True, False),
            ("prive", False, False, False),
            ("v_catalog", True, True, False),
        ]
    )
    cat, ex = make_catalog(catalogue=donnees)
    res = await cat.schemas("c")
    assert {s["name"]: s["access"] for s in res["schemas"]} == {
        "public": "write",
        "ventes": "read",
        "prive": "none",
    }
    assert ex.counts["SQL_LOAD_SCHEMAS"] == 1
    # D-116 : pas de HAS_SCHEMA_PRIVILEGE dans Vertica 25.4 ; droits lus dans v_catalog.grants.
    assert "HAS_SCHEMA_PRIVILEGE" not in catalog.SQL_LOAD_SCHEMAS
    assert "v_catalog.grants" in catalog.SQL_LOAD_SCHEMAS
    assert "CREATE" in catalog.SQL_LOAD_SCHEMAS and "USAGE" in catalog.SQL_LOAD_SCHEMAS
    assert "%" not in catalog.SQL_LOAD_SCHEMAS


async def test_EXG_L2_01_schemas_masque_les_schemas_systeme_par_defaut():
    cat, _ = make_catalog()
    assert await cat.schemas("c") == {
        "schemas": [
            {"name": "public", "access": "read"},
            {"name": "ventes", "access": "read"},
        ]
    }
    names = [s["name"] for s in (await cat.schemas("c", include_system=True))["schemas"]]
    assert "v_catalog" in names


# ---------------------------------------------------------------- objets
async def test_CA_L2_03_pagination_sans_doublon_ni_oubli():
    tables = [("public", f"t{i:03d}") for i in range(5)]
    cat, _ = make_catalog(catalogue=CatalogueData(tables=tables, views=[]))
    vus, flags, offset = [], [], 0
    for _ in range(3):
        page = await cat.objects("c", "public", offset=offset, limit=2)
        vus += [i["name"] for i in page["items"]]
        flags.append(page["hasMore"])
        offset += 2
    assert vus == [f"t{i:03d}" for i in range(5)]
    assert flags == [True, True, False]


async def test_EXG_L2_02_kind_et_filtre_q():
    cat, _ = make_catalog()
    vues = await cat.objects("c", "public", kind="view")
    assert [i["name"] for i in vues["items"]] == ["vclients"]
    filtre = await cat.objects("c", "public", q="CLI")
    assert [i["name"] for i in filtre["items"]] == ["clients", "vclients"]
    tous = await cat.objects("c", "public")
    assert {i["kind"] for i in tous["items"]} == {"table", "view"}


async def test_EXG_L2_02_kind_invalide_et_limites():
    cat, _ = make_catalog()
    for kwargs in ({"kind": "x"}, {"offset": -1}, {"limit": 0}):
        with pytest.raises(ExplorerError) as exc:
            await cat.objects("c", "public", **kwargs)
        assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError) as exc:
        await cat.objects("c", "public", limit=catalog.MAX_PAGE_SIZE + 1)
    assert exc.value.code == "LIMIT_EXCEEDED"


async def test_CA_L2_09_schema_inexistant():
    cat, _ = make_catalog()
    with pytest.raises(ExplorerError) as exc:
        await cat.objects("c", "absent")
    assert exc.value.code == "OBJECT_NOT_FOUND" and exc.value.status == 404


async def test_CA_L2_10_noms_dangereux_ne_touchent_jamais_le_sql():
    """CA-L2-10 : apostrophe et point-virgule restent des donnees, jamais du SQL."""
    cat, fake = make_catalog()
    mechant = "x'; DROP TABLE t;--"
    with pytest.raises(ExplorerError):
        await cat.objects("c", mechant)
    with pytest.raises(ExplorerError):
        await cat.columns("c", mechant, "t")
    assert all(mechant not in sql for sql in fake.sql)


# ---------------------------------------------------------------- colonnes
async def test_CA_L2_05_colonnes_de_table():
    cat, _ = make_catalog()
    res = await cat.columns("c", "public", "clients")
    assert res["columns"] == [
        {"name": "id", "type": "int", "nullable": False, "position": 1},
        {"name": "nom", "type": "varchar(80)", "nullable": True, "position": 2},
    ]


async def test_CA_L2_06_colonnes_de_vue_meme_forme():
    cat, _ = make_catalog()
    res = await cat.columns("c", "public", "vclients")
    assert res["columns"][1] == {
        "name": "montant",
        "type": "numeric",
        "nullable": True,  # prudent : view_columns ne donne pas la nullabilite (Q-12)
        "position": 2,
    }


async def test_CA_L2_07_plus_de_200_colonnes_renvoyees_entierement():
    colonnes = [("public", "large", f"c{i}", "int", True, i + 1) for i in range(450)]
    cat, _ = make_catalog(catalogue=CatalogueData(tables=[("public", "large")], columns=colonnes))
    assert len((await cat.columns("c", "public", "large"))["columns"]) == 450


async def test_CA_L2_09_objet_inexistant():
    cat, _ = make_catalog()
    with pytest.raises(ExplorerError) as exc:
        await cat.columns("c", "public", "absent")
    assert exc.value.code == "OBJECT_NOT_FOUND"


async def test_fiche_objet_type_et_date_en_requete_directe():
    cat, _ = make_catalog()
    info = await cat.object_info("c", "public", "clients")
    assert info == {"kind": "table", "temporary": False, "createdAt": "2026-01-02 03:04:05"}
    vue = await cat.object_info("c", "public", "vclients")
    assert vue["kind"] == "view" and vue["createdAt"] == "2026-02-03 04:05:06"
    with pytest.raises(ExplorerError):
        await cat.object_info("c", "public", "absent")


async def test_select_sql_revalide_objet_et_colonnes():
    cat, _ = make_catalog()
    res = await cat.select_sql("c", "public", "clients", ["nom"], 10)
    assert '"nom"' in res["sql"] and '"public"."clients"' in res["sql"]
    assert '"id"' not in res["sql"]
    with pytest.raises(ExplorerError) as exc:
        await cat.select_sql("c", "public", "clients", ["inconnue"], 10)
    assert exc.value.code == "INVALID_REQUEST"


# ---------------------------------------------------------------- recherche
async def test_CA_L2_08_recherche_minimum_2_caracteres_et_limite():
    cat, _ = make_catalog()
    with pytest.raises(ExplorerError) as exc:
        await cat.search("c", "a")
    assert exc.value.code == "INVALID_REQUEST"
    res = await cat.search("c", "cli", limit=2)
    assert res["items"] == [
        {"schema": "public", "name": "clients", "kind": "table"},
        {"schema": "public", "name": "vclients", "kind": "view"},
    ]


async def test_recherche_exclut_les_schemas_systeme_sauf_demande():
    cat, _ = make_catalog(
        catalogue=CatalogueData(tables=[("v_catalog", "tables"), ("public", "tables_x")])
    )
    assert [i["name"] for i in (await cat.search("c", "tab"))["items"]] == ["tables_x"]
    trouves = (await cat.search("c", "tab", include_system=True))["items"]
    assert [i["schema"] for i in trouves] == ["public", "v_catalog"]


async def test_recherche_de_colonnes_filtre_schema_et_systeme():
    cat, _ = make_catalog()
    for schema in ("public", "ventes", "v_catalog"):
        await cat.objects("c", schema)  # l'ouverture charge les colonnes du schema (D-92)
    tout = await cat.search_columns("c", "id")
    assert {i["object"] for i in tout["items"]} == {"clients", "vclients", "commandes"}
    dans_ventes = await cat.search_columns("c", "client", schema="ventes")
    assert dans_ventes["items"][0]["column"] == "client_id"
    sys_ = await cat.search_columns("c", "table_name")
    assert sys_["items"] == []
    sys_ok = await cat.search_columns("c", "table_name", include_system=True)
    assert sys_ok["items"][0]["schema"] == "v_catalog"


# ---------------------------------------------------------------- cache
async def test_cache_charge_une_fois_puis_sert_toutes_les_requetes():
    cat, fake = make_catalog()
    await cat.schemas("c")
    await cat.objects("c", "public")
    await cat.columns("c", "public", "clients")
    await cat.search("c", "cli")
    await cat.search_columns("c", "id")
    assert fake.counts["SQL_LOAD_SCHEMAS"] == 1
    assert fake.counts["SQL_LOAD_TABLES"] == 1
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS"] == 0  # jamais pour tout le catalogue (D-92)
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == 1  # le schema public, une seule fois


async def test_cache_concurrent_une_seule_lecture():
    cat, fake = make_catalog()
    await asyncio.gather(*(cat.objects("c", "public") for _ in range(10)))
    assert fake.counts["SQL_LOAD_SCHEMAS"] == 1


async def test_cache_ttl_24_heures_puis_relecture():
    horloge = Horloge()
    cat, fake = make_catalog(clock=horloge)
    await cat.schemas("c")
    horloge.t += 23 * 3600
    await cat.schemas("c")
    assert fake.counts["SQL_LOAD_SCHEMAS"] == 1
    horloge.t += 2 * 3600
    await cat.schemas("c")
    assert fake.counts["SQL_LOAD_SCHEMAS"] == 2


async def test_refresh_relit_le_catalogue_a_la_demande():
    cat, fake = make_catalog()
    await cat.schemas("c")
    fake.catalogue.tables.append(("public", "nouvelle"))
    assert "nouvelle" not in [i["name"] for i in (await cat.objects("c", "public"))["items"]]
    statut = await cat.refresh("c")
    assert statut["status"] in ("loading", "objects", "ready")
    assert "nouvelle" in [i["name"] for i in (await cat.objects("c", "public"))["items"]]
    assert fake.counts["SQL_LOAD_TABLES"] == 2


async def test_status_absent_puis_pret():
    cat, _ = make_catalog()
    assert cat.status("c")["status"] == "absent"
    await cat.columns("c", "public", "clients")
    statut = cat.status("c")
    assert statut["status"] == "ready"
    assert statut["counts"] == {"schemas": 3, "objects": 4, "columns": 4}
    assert statut["columnsSchemas"] == ["public"]


async def test_CA_L21_01_aucune_colonne_chargee_sans_ouvrir_de_schema():
    """CA-L21-01 : sans ouvrir de schema, aucune colonne n'est chargee et le statut est pret."""
    cat, fake = make_catalog()
    await cat.schemas("c")
    await cat.search("c", "cli")
    statut = cat.status("c")
    assert statut["status"] == "ready"
    assert statut["counts"]["columns"] == 0 and statut["columnsSchemas"] == []
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS"] == 0
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == 0


async def test_CA_L21_02_ouvrir_un_schema_charge_ses_colonnes_en_arriere_plan():
    """CA-L21-02 : lister les objets d'un schema lance le chargement de ses colonnes."""
    cat, fake = make_catalog()
    await cat.objects("c", "public")
    await cat.objects("c", "public")  # une seconde ouverture ne relit rien
    assert cat.status("c")["status"] == "objects"  # chargement des colonnes en cours
    await cat.search_columns("c", "id")  # attend la fin du chargement en cours
    assert cat.status("c")["status"] == "ready"
    assert cat.status("c")["columnsSchemas"] == ["public"]
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == 1
    assert fake.params[-1] == ("public",) or ("public",) in fake.params


async def test_CA_L21_03_la_recherche_globale_ne_porte_que_sur_les_schemas_charges():
    """CA-L21-03 : sans schema charge, rien n'est trouve ; avec, seulement ce schema."""
    cat, _ = make_catalog()
    await cat.schemas("c")
    assert (await cat.search_columns("c", "id"))["items"] == []
    await cat.objects("c", "ventes")
    schemas = {i["schema"] for i in (await cat.search_columns("c", "id"))["items"]}
    assert schemas == {"ventes"}


async def test_CA_L21_04_l_actualisation_complete_garde_le_meme_perimetre():
    """CA-L21-04 : refresh relit les objets et les colonnes des seuls schemas charges."""
    cat, fake = make_catalog()
    await cat.columns("c", "public", "clients")
    assert cat.status("c")["columnsSchemas"] == ["public"]
    await cat.objects("c", "ventes")  # charge ventes aussi
    await cat.search_columns("c", "id")
    avant = fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"]
    await cat.refresh("c")
    await cat.search_columns("c", "id")  # attend la restauration
    statut = cat.status("c")
    assert statut["status"] == "ready"
    assert statut["columnsSchemas"] == ["public", "ventes"]
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == avant + 2
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS"] == 0
    assert fake.counts["SQL_LOAD_SCHEMAS"] == 2


async def test_CA_L21_04_l_expiration_garde_aussi_le_perimetre():
    horloge = Horloge()
    cat, fake = make_catalog(clock=horloge)
    await cat.columns("c", "public", "clients")
    horloge.t += 25 * 3600
    await cat.schemas("c")  # recree l'entree expiree
    await cat.search_columns("c", "id")
    assert cat.status("c")["columnsSchemas"] == ["public"]
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == 2


async def test_CA_L21_04_un_schema_disparu_n_est_pas_recharge_ni_en_erreur():
    cat, fake = make_catalog()
    await cat.columns("c", "public", "clients")
    fake.catalogue.schemas = [s for s in fake.catalogue.schemas if s[0] != "public"]
    await cat.refresh("c")
    await cat.search_columns("c", "id")
    assert cat.status("c")["status"] == "ready"
    assert cat.status("c")["columnsSchemas"] == []


async def test_actualisation_d_un_schema_seulement():
    cat, fake = make_catalog()
    await cat.schemas("c")
    await cat.columns("c", "public", "clients")
    fake.catalogue.tables.append(("public", "nouvelle"))
    fake.catalogue.columns.append(("public", "nouvelle", "x", "int", True, 1))
    statut = await cat.refresh_schema("c", "public")
    assert statut["status"] in ("objects", "ready", "loading")
    noms = [i["name"] for i in (await cat.objects("c", "public"))["items"]]
    assert "nouvelle" in noms
    assert (await cat.columns("c", "public", "nouvelle"))["columns"][0]["name"] == "x"
    assert fake.counts["SQL_LOAD_TABLES_OF"] == 1
    assert fake.counts["SQL_LOAD_TABLES"] == 1  # le catalogue entier n'a pas ete relu


async def test_actualisation_schema_inconnu():
    cat, _ = make_catalog()
    with pytest.raises(ExplorerError) as exc:
        await cat.refresh_schema("c", "absent")
    assert exc.value.code == "OBJECT_NOT_FOUND"


async def test_erreur_de_chargement_puis_nouvel_essai():
    donnees = CatalogueData()
    donnees.fail_next["SQL_LOAD_SCHEMAS"] = ExplorerError("QUERY_FAILED", "boum", "")
    cat, _ = make_catalog(catalogue=donnees)
    with pytest.raises(ExplorerError):
        await cat.schemas("c")
    assert cat.status("c")["status"] == "absent"
    assert (await cat.schemas("c"))["schemas"]


async def test_aucune_requete_hors_catalogue_ni_projection():
    cat, fake = make_catalog()
    await cat.columns("c", "public", "clients")
    await cat.search_columns("c", "id")
    assert not any("projection" in sql.lower() for sql in fake.sql)
    # Seuls les chargements d'un schema portent un parametre lie : son nom (RT-02).
    assert all(p == ("public",) for p in fake.params if p)


# ---------------------------------------------------------------- API
@pytest.fixture
def api(jp_web_app):
    cat, fake = make_catalog()
    state = handlers.ExplorerState()
    state.catalog = cat
    handlers.setup_route_handlers(jp_web_app, state)
    return fake


async def get(jp_fetch, *parts, **params):
    return json.loads((await jp_fetch("vertica-explorer", "api", *parts, params=params)).body)


async def test_api_schemas_objects_search(jp_fetch, api):
    assert await get(jp_fetch, "schemas", connection="c") == {
        "schemas": [
            {"name": "public", "access": "read"},
            {"name": "ventes", "access": "read"},
        ]
    }
    page = await get(jp_fetch, "schemas", "public", "objects", connection="c", limit="1")
    assert page["hasMore"] is True and len(page["items"]) == 1 and page["limit"] == 1
    found = await get(jp_fetch, "search", connection="c", q="cli")
    assert found["items"][0]["name"] == "clients"


async def test_api_statut_et_actualisation_du_cache(jp_fetch, api):
    statut = await get(jp_fetch, "connections", "c", "catalog")
    assert statut["status"] == "absent"
    await get(jp_fetch, "schemas", connection="c")
    apres = await get(jp_fetch, "connections", "c", "catalog")
    assert apres["status"] in ("objects", "ready", "loading")
    resp = await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "c",
        "catalog",
        "refresh",
        method="POST",
        body="{}",
    )
    assert "status" in json.loads(resp.body)


async def test_api_actualisation_d_un_schema(jp_fetch, api):
    await get(jp_fetch, "schemas", connection="c")
    resp = await jp_fetch(
        "vertica-explorer",
        "api",
        "connections",
        "c",
        "schemas",
        "public",
        "catalog",
        "refresh",
        method="POST",
        body="{}",
    )
    assert "status" in json.loads(resp.body)
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer",
            "api",
            "connections",
            "c",
            "schemas",
            "absent",
            "catalog",
            "refresh",
            method="POST",
            body="{}",
        )
    assert exc.value.code == 404


async def test_api_erreurs_de_parametres(jp_fetch, api):
    cas = [
        (("schemas",), {}, 400),  # connection manquante
        (("schemas", "public", "objects"), {"connection": "c", "limit": "abc"}, 400),
        (("search",), {"connection": "c", "q": "a"}, 400),
        (("schemas", "absent", "objects"), {"connection": "c"}, 404),
    ]
    for parts, params, code in cas:
        with pytest.raises(HTTPClientError) as exc:
            await get(jp_fetch, *parts, **params)
        assert exc.value.code == code, parts
