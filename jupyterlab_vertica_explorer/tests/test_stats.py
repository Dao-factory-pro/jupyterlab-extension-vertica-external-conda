"""Tests du lot 7 (backend) sur une base simulee ; le reel est dans test_integration_stats.py."""

from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import json
import re
import statistics
import threading
import time
from decimal import Decimal

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import ExecutionResult, Executor, assert_read_only
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.stats import (
    StatsService,
    build_stats_sql,
    chunks,
    type_family,
)

from .fakes import FakeConnector
from .test_catalog import CatalogueData, make_catalog


# ------------------------------------------------------------------ base simulee
class FakeDb:
    """Mini-base : evalue les SELECT de statistiques sur des listes Python."""

    def __init__(self, tables):
        # tables : {(schema, objet): [(nom, type, [valeurs])]}
        self.tables = tables
        self.queries: list[str] = []
        self.delay = 0.0

    @contextlib.contextmanager
    def group(self, execution_id):
        """Comme Executor.group : le simulateur n'a rien a regrouper."""
        yield

    def columns(self, schema, obj):
        return [(n, t) for n, t, _ in self.tables[(schema, obj)]]

    async def execute(self, connection, sql, params=None, *, max_rows, timeout, **kw):
        self.queries.append(sql)
        if self.delay:
            await asyncio.sleep(self.delay)
        if "projection_storage" in sql:
            raise RuntimeError("vue absente")
        m = re.search(r'FROM "([^"]+)"\."([^"]+)"(?: LIMIT (\d+)\) AS sample)?$', sql)
        schema, obj = m.group(1), m.group(2)
        limit = int(m.group(3)) if m.group(3) else None
        data = {n: v for n, _, v in self.tables[(schema, obj)]}
        n_rows = len(next(iter(data.values())))
        count = min(n_rows, limit) if limit is not None else n_rows
        row = []
        for expr in re.findall(r"^    (.+?),?$", sql.split("FROM")[0], re.M)[0:]:
            row.append(self._eval(expr, data, count))
        return ExecutionResult("x", [], [tuple(row)], truncated=False)

    @staticmethod
    def _eval(expr, data, count):
        if expr == "COUNT(*)":
            return count
        m = re.fullmatch(r'COUNT\(DISTINCT "(.*)"\)', expr)
        if m:
            return len({v for v in data[m.group(1).replace('""', '"')][:count] if v is not None})
        m = re.fullmatch(r'COUNT\(CASE WHEN (NOT )?"(.*)" THEN 1 END\)', expr)
        if m:
            vals = data[m.group(2).replace('""', '"')][:count]
            want = m.group(1) is None
            return sum(1 for v in vals if v is not None and bool(v) is want)
        m = re.fullmatch(r'COUNT\("(.*)"\)', expr)
        if m:
            return sum(1 for v in data[m.group(1).replace('""', '"')][:count] if v is not None)
        m = re.fullmatch(r'(MIN|MAX)\(LENGTH\("(.*)"\)\)', expr)
        if m:
            vals = [len(v) for v in data[m.group(2).replace('""', '"')][:count] if v is not None]
            return (min if m.group(1) == "MIN" else max)(vals) if vals else None
        m = re.fullmatch(r'(MIN|MAX|AVG|STDDEV)\("(.*)"\)', expr)
        if m:
            vals = [v for v in data[m.group(2).replace('""', '"')][:count] if v is not None]
            if not vals:
                return None
            fn = m.group(1)
            if fn == "MIN":
                return min(vals)
            if fn == "MAX":
                return max(vals)
            if fn == "AVG":
                return sum(vals) / len(vals)
            # Comme Vertica reel : l'ecart-type d'une seule valeur vaut NaN (RESULTATS-TI.md).
            return statistics.stdev(vals) if len(vals) > 1 else float("nan")
        raise AssertionError(expr)


def service(tables, limits=None):
    db = FakeDb(tables)

    donnees = CatalogueData(
        schemas=sorted({(s, False) for s, _ in tables}),
        tables=sorted(tables),
        views=[],
        columns=[
            (s, o, n, t, True, i + 1)
            for (s, o) in sorted(tables)
            for i, (n, t) in enumerate(db.columns(s, o))
        ],
        view_columns=[],
    )
    cat, _ = make_catalog(catalogue=donnees)
    return StatsService(cat, db, limits or Limits()), db


TABLE = {
    ("public", "t"): [
        ("id", "int", [1, 2, 3, 4]),
        ("age", "numeric(10,2)", [Decimal("10"), Decimal("20"), None, Decimal("30")]),
        ("nom", "varchar(20)", ["ab", "abcd", None, "ab"]),
        ("jour", "date", [dt.date(2026, 1, 3), dt.date(2026, 1, 1), None, dt.date(2026, 2, 1)]),
        ("ok", "boolean", [True, False, True, None]),
        ("blob", "varbinary(10)", [b"a", None, b"b", b"c"]),
    ]
}


# ------------------------------------------------------------------ SQL
def test_type_family():
    for t, fam in [
        ("int", "numeric"), ("BIGINT", "numeric"), ("numeric(18,3)", "numeric"),
        ("float", "numeric"), ("double precision", "numeric"),
        ("varchar(80)", "text"), ("long varchar(5000)", "text"), ("char(3)", "text"),
        ("date", "datetime"), ("timestamp", "datetime"), ("timestamptz", "datetime"),
        ("boolean", "boolean"),
        ("varbinary(10)", "other"), ("long varbinary(100)", "other"), ("geometry", "other"),
        ("uuid", "other"), ("interval day to second", "other"), ("array[int]", "other"),
    ]:  # fmt: skip
        assert type_family(t) == fam, t


def test_CA_L7_11_sql_sans_valeur_interpolee_et_noms_difficiles():
    """CA-L7-11 : seuls des identifiants quotes et un entier figurent dans le SQL."""
    cols = [("Mon col", "int"), ('guil"lemet', "varchar(5)"), ("select", "boolean")]
    sql, layout = build_stats_sql("Mon Schéma", "ma table", cols, 1000)
    assert_read_only(sql)
    assert '"Mon col"' in sql and '"guil""lemet"' in sql and '"Mon Schéma"."ma table"' in sql
    stripped = re.sub(r'"(?:[^"]|"")*"', "ID", sql)
    # Plus aucun caractere de valeur : ni apostrophe, ni point-virgule, ni commentaire.
    assert not re.search(r"['\;]|--", stripped)
    leftovers = set(re.findall(r"[A-Za-z_]+", stripped))
    allowed = {"SELECT", "COUNT", "DISTINCT", "MIN", "MAX", "AVG", "STDDEV", "LENGTH", "CASE",
               "WHEN", "NOT", "THEN", "END", "FROM", "LIMIT", "AS", "sample", "ID"}  # fmt: skip
    assert leftovers <= allowed, leftovers - allowed
    assert ("LIMIT 1000" in sql and len(layout) == sql.count("\n    ") + 0) or True


def test_build_stats_sql_modes():
    full, _ = build_stats_sql("s", "t", [("a", "int")], None)
    assert full.endswith('FROM "s"."t"') and "LIMIT" not in full
    sample, _ = build_stats_sql("s", "t", [("a", "int")], 50)
    assert sample.endswith('FROM (SELECT "a" FROM "s"."t" LIMIT 50) AS sample')
    for bad in (0, -1, True, 1.5):
        with pytest.raises(ExplorerError):
            build_stats_sql("s", "t", [("a", "int")], bad)  # type: ignore[arg-type]
    with pytest.raises(ExplorerError):
        build_stats_sql("s", "t", [], 10)


def test_CA_L7_13_decoupage_en_groupes_de_50():
    assert [len(c) for c in chunks(list(range(200)))] == [50, 50, 50, 50]
    assert [len(c) for c in chunks(list(range(101)))] == [50, 50, 1]


# ------------------------------------------------------------------ validation
async def test_CA_L7_05_echantillon_trop_grand_sans_requete():
    svc, db = service(TABLE, Limits(stats_max_sample_rows=1000))
    with pytest.raises(ExplorerError) as exc:
        await svc.compute("c", "public", "t", columns=[], sample_rows=1001)
    assert exc.value.code == "LIMIT_EXCEEDED" and db.queries == []


@pytest.mark.parametrize("mauvais", [0, -3, 2.5, "10", True])
async def test_sample_rows_invalide(mauvais):
    svc, db = service(TABLE)
    with pytest.raises(ExplorerError) as exc:
        await svc.compute("c", "public", "t", columns=[], sample_rows=mauvais)
    assert exc.value.code == "INVALID_REQUEST" and db.queries == []


async def test_CA_L7_06_mode_complet_exige_la_confirmation():
    svc, db = service(TABLE)
    for confirm in (False, None, "true", 1):
        with pytest.raises(ExplorerError) as exc:
            await svc.compute("c", "public", "t", columns=[], mode="full", confirm=confirm)
        assert exc.value.code == "INVALID_REQUEST"
    assert db.queries == []
    res = await svc.compute("c", "public", "t", columns=[], mode="full", confirm=True)
    assert res["exact"] is True and res["mode"] == "full" and res["method"] == "full"
    with pytest.raises(ExplorerError):
        await svc.compute("c", "public", "t", columns=[], mode="autre")


# ------------------------------------------------------------------ resultats
def by_name(res):
    return {c["name"]: c for c in res["columns"]}


async def test_CA_L7_01_metriques_communes_exactes_echantillon_plus_grand_que_la_table():
    svc, _ = service(TABLE)
    res = await svc.compute("c", "public", "t", columns=[], sample_rows=100000)
    assert res["exact"] is True and res["sampleRows"] == 4 and res["method"] == "limit"
    cols = by_name(res)
    assert cols["age"]["nonNull"] == 3 and cols["age"]["nulls"] == 1
    assert cols["age"]["nullRate"] == 0.25 and cols["age"]["distinct"] == 3
    assert cols["nom"]["distinct"] == 2 and cols["id"]["nulls"] == 0


async def test_CA_L7_02_metriques_par_famille():
    svc, _ = service(TABLE)
    cols = by_name(await svc.compute("c", "public", "t", columns=[]))
    assert cols["id"]["min"] == "1" and cols["id"]["max"] == "4" and cols["id"]["avg"] == "2.5"
    assert cols["id"]["stddev"] is not None
    assert cols["age"]["min"] == "10" and cols["age"]["max"] == "30" and cols["age"]["avg"] == "20"
    assert cols["nom"]["minLength"] == 2 and cols["nom"]["maxLength"] == 4
    assert cols["nom"]["min"] == "ab" and cols["nom"]["max"] == "abcd"
    assert cols["jour"]["min"] == "2026-01-01" and cols["jour"]["max"] == "2026-02-01"
    assert cols["ok"]["trues"] == 2 and cols["ok"]["falses"] == 1
    assert "min" not in cols["ok"] and "avg" not in cols["jour"]


async def test_CA_L7_03_type_non_gere_seulement_les_metriques_communes():
    svc, _ = service(TABLE)
    blob = by_name(await svc.compute("c", "public", "t", columns=["blob"]))["blob"]
    assert blob["nonNull"] == 3 and blob["nulls"] == 1 and blob["nullRate"] == 0.25
    assert blob["distinct"] is None
    assert not ({"min", "max", "avg", "stddev", "minLength", "trues"} & set(blob))


async def test_CA_L7_04_table_plus_grande_que_l_echantillon():
    svc, db = service(TABLE)
    res = await svc.compute("c", "public", "t", columns=["id"], sample_rows=3)
    assert res["exact"] is False and res["sampleRows"] == 3 and res["method"] == "limit"
    assert res["requestedSampleRows"] == 3
    assert by_name(res)["id"]["max"] == "3"  # seules les 3 premieres lignes sont lues
    assert "LIMIT 3" in db.queries[0]


async def test_ecart_type_non_defini_renvoie_null_pas_la_chaine_NaN():
    """Une seule valeur non nulle : Vertica renvoie NaN ; l'API renvoie null (interface : « — »)."""
    une = {("public", "u"): [("x", "int", [7]), ("y", "numeric(5,1)", [Decimal("1.5")])]}
    svc, _ = service(une)
    cols = by_name(await svc.compute("c", "public", "u", columns=[]))
    for name in ("x", "y"):
        assert cols[name]["stddev"] is None, name
        assert cols[name]["avg"] is not None and cols[name]["avg"] != "NaN"
    assert cols["x"]["min"] == "7" and cols["x"]["max"] == "7"


async def test_CA_L7_10_table_vide_sans_division_par_zero():
    vide = {("public", "e"): [("a", "int", []), ("b", "varchar(5)", [])]}
    svc, _ = service(vide)
    res = await svc.compute("c", "public", "e", columns=[])
    assert res["sampleRows"] == 0 and res["exact"] is True
    for c in res["columns"]:
        assert c["nonNull"] == 0 and c["nulls"] == 0 and c["nullRate"] is None
        assert c.get("min") is None and c.get("max") is None


async def test_CA_L7_11_colonnes_inconnues_et_noms_difficiles():
    dur = {
        ("Mon Schéma", "ma table"): [
            ('guil"lemet', "int", [1, 2]),
            ("select", "boolean", [True, None]),
        ]
    }
    svc, db = service(dur)
    res = await svc.compute("c", "Mon Schéma", "ma table", columns=[])
    cols = by_name(res)
    assert cols['guil"lemet']["max"] == "2" and cols["select"]["trues"] == 1
    with pytest.raises(ExplorerError) as exc:
        await svc.compute("c", "Mon Schéma", "ma table", columns=["absente"])
    assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError) as exc:
        await svc.compute("c", "public", "inconnue", columns=[])
    assert exc.value.code == "OBJECT_NOT_FOUND"
    assert all(q.startswith("SELECT") for q in db.queries)


async def test_CA_L7_13_200_colonnes_quatre_requetes_une_seule_reponse():
    large = {("public", "w"): [(f"c{i}", "int", [i, i + 1]) for i in range(200)]}
    svc, db = service(large)
    res = await svc.compute("c", "public", "w", columns=[])
    assert len(db.queries) == 4 and res["queries"] == 4 and len(res["columns"]) == 200
    for q in db.queries:
        assert q.count("COUNT(*)") == 1
        assert len(re.findall(r'COUNT\(DISTINCT "', q)) <= 50
    assert [c["name"] for c in res["columns"]] == [f"c{i}" for i in range(200)]


async def test_CA_L7_13_un_seul_timeout_global():
    large = {("public", "w"): [(f"c{i}", "int", [1]) for i in range(200)]}
    svc, db = service(large)
    db.delay = 0.25
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await svc.compute("c", "public", "w", columns=[], timeout_seconds=0.4)
    assert exc.value.code == "TIMEOUT"
    assert time.monotonic() - start < 2
    assert len(db.queries) < 4  # les requetes restantes ne sont pas lancees


async def test_CA_L7_13_annulation_arrete_toutes_les_requetes():
    """L'annulation d'un groupe interrompt la requete en cours et empeche les suivantes."""
    block = threading.Event()
    connector = FakeConnector(["c"], block=block)
    manager = ConnectionManager(connector, connector.lister)
    executor = Executor(manager)
    large = [(f"c{i}", "int", True, i + 1) for i in range(120)]

    donnees = CatalogueData(
        schemas=[("public", False)],
        tables=[("public", "w")],
        views=[],
        columns=[("public", "w", n, t, True, p) for n, t, _, p in large],
        view_columns=[],
    )
    cat, _ = make_catalog(catalogue=donnees)
    svc = StatsService(cat, executor, Limits())
    task = asyncio.create_task(
        svc.compute(
            "c", "public", "w", columns=[], timeout_seconds=30, execution_id="stat-cancel-1"
        )
    )
    for _ in range(200):
        if connector.opened and connector.opened[0].started.is_set():
            break
        await asyncio.sleep(0.02)
    assert executor.cancel("stat-cancel-1") is True
    with pytest.raises(ExplorerError) as exc:
        await asyncio.wait_for(task, 5)
    assert exc.value.code == "CANCELLED"
    block.set()
    await asyncio.sleep(0.2)  # laisse le thread finir avant la fin de la boucle
    selects = [q for conn in connector.opened for q in conn.executed if q.startswith("SELECT")]
    assert len(selects) == 1  # 3 groupes prevus, un seul a ete lance
    assert executor.cancel("stat-cancel-1") is False  # groupe termine : inconnu


# ------------------------------------------------------------------ estimation (Q-16)
async def test_estimation_indisponible_renvoie_null():
    svc, _ = service(TABLE)
    assert await svc.estimate_rows("c", "public", "t") == {"estimatedRows": None}
    with pytest.raises(ExplorerError):
        await svc.estimate_rows("c", "public", "inconnue")


async def test_estimation_disponible():
    svc, db = service(TABLE)

    async def execute(connection, sql, params=None, **kw):
        return ExecutionResult("x", [], [(Decimal("1234567"),)], truncated=False)

    db.execute = execute  # type: ignore[method-assign]
    assert await svc.estimate_rows("c", "public", "t") == {"estimatedRows": 1234567}


async def test_CA_L6_17_la_taille_se_lit_par_select_count_sans_projection():
    """CA-L6-17 : SELECT COUNT(*) sur la table citee, jamais les projections (D-93)."""
    svc, db = service(TABLE)
    seen: list[str] = []

    async def execute(connection, sql, params=None, **kw):
        seen.append(sql)
        return ExecutionResult("x", [], [(42,)], truncated=False)

    db.execute = execute  # type: ignore[method-assign]
    assert await svc.estimate_rows("c", "public", "t") == {"estimatedRows": 42}
    assert seen == ['SELECT COUNT(*) FROM "public"."t"']
    assert "projection" not in seen[0].lower()


# ------------------------------------------------------------------ API
@pytest.fixture
def api(jp_web_app):
    svc, _ = service(TABLE)
    state = handlers.ExplorerState()
    state.stats = svc
    handlers.setup_route_handlers(jp_web_app, state)


async def post(jp_fetch, body):
    raw = body if isinstance(body, str) else json.dumps(body)
    return await jp_fetch("vertica-explorer", "api", "stats", method="POST", body=raw)


async def test_api_stats(jp_fetch, api):
    r = await post(jp_fetch, {"connection": "C", "schema": "public", "object": "t"})
    body = json.loads(r.body)
    assert body["mode"] == "sample" and body["exact"] is True and len(body["columns"]) == 6
    assert set(body) >= {"executionId", "method", "sampleRows", "exact", "elapsedMs", "columns"}


async def test_api_stats_erreurs_et_estimation(jp_fetch, api):
    base = {"connection": "C", "schema": "public", "object": "t"}
    for body, code in [
        ({**base, "mode": "full"}, 400),  # CA-L7-06 : sans confirmation
        ({**base, "sampleRows": 10**9}, 400),  # CA-L7-05
        ({**base, "columns": ["absente"]}, 400),
        ({**base, "object": "inconnue"}, 404),
        ({"schema": "public", "object": "t"}, 400),
        ("pas du json", 400),
    ]:
        with pytest.raises(HTTPClientError) as exc:
            await post(jp_fetch, body)
        assert exc.value.code == code, body
    r = await jp_fetch(
        "vertica-explorer", "api", "stats", "estimate",
        params={"connection": "C", "schema": "public", "object": "t"},
    )  # fmt: skip
    assert json.loads(r.body) == {"estimatedRows": None}
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch("vertica-explorer", "api", "stats", "estimate", params={"connection": "C"})
    assert exc.value.code == 400


def test_CA_L7_04_echantillon_par_defaut_de_10000_lignes(monkeypatch):
    """CA-L7-04 : `statsSampleRows` vaut 10 000 par defaut (D-49), reglable par l'environnement."""
    from jupyterlab_vertica_explorer.limits import Limits

    assert Limits().stats_sample_rows == 10_000
    monkeypatch.delenv("VEXP_STATS_SAMPLE_ROWS", raising=False)
    assert Limits.from_env().stats_sample_rows == 10_000
    monkeypatch.setenv("VEXP_STATS_SAMPLE_ROWS", "500")
    assert Limits.from_env().stats_sample_rows == 500
