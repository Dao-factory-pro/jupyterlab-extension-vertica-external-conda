"""Tests du lot 8 (editeur SQL) sur une base simulee ; le reel est dans test_integration_sql.py."""

from __future__ import annotations

import contextlib
import json
import re
from decimal import Decimal

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import ExecutionResult, Executor, assert_read_only
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.sqlrun import SqlService
from jupyterlab_vertica_explorer.sqlscan import MAX_SQL_LENGTH, mask_code, prepare
from jupyterlab_vertica_explorer.stats import StatsService

from .fakes import FakeConnector


# ------------------------------------------------------------------ CA-L8-01 : une instruction
@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1",
        "SELECT 1;",
        "  SELECT 1 ;  ",
        "SELECT 1; -- fin",
        "SELECT 1; /* fin */",
        "SELECT 'a;b'",
        'SELECT "a;b" FROM t',
        "SELECT $$a;b$$",
        "SELECT $x$a;b$x$",
        "SELECT 1 -- a;b",
        "SELECT /* a;b */ 1",
        "SELECT 'it''s; ok'",
    ],
)
def test_CA_L8_01_une_seule_instruction_acceptee(sql):
    assert prepare(sql).kind == "read"


@pytest.mark.parametrize(
    "sql",
    ["SELECT 1; SELECT 2", "SELECT 1;SELECT 2;", "", "   ", "-- rien", None, 12, "SELECT\x001"],
)
def test_CA_L8_01_refus(sql):
    with pytest.raises(ExplorerError) as exc:
        prepare(sql)
    assert exc.value.code == "INVALID_REQUEST"


def test_CA_L8_01_texte_trop_long_et_point_virgule_final_retire():
    with pytest.raises(ExplorerError):
        prepare("SELECT " + "1" * MAX_SQL_LENGTH)
    assert prepare("SELECT 1 ;").sql == "SELECT 1"
    assert prepare("SELECT 'a;b';").sql == "SELECT 'a;b'"
    assert len(mask_code("SELECT 'x'")) == len("SELECT 'x'")


# ------------------------------------------------------------------ CA-L8-02 : classement
@pytest.mark.parametrize(
    "sql",
    [
        "select 1",
        "  WITH x AS (SELECT 1) SELECT * FROM x",
        "(SELECT 1)",
        "((select 1))",
        "EXPLAIN SELECT 1",
        "SHOW search_path",
        "-- commentaire\nSELECT 1",
        "/* c */ select 1",
    ],
)
def test_CA_L8_02_lectures(sql):
    assert prepare(sql).kind == "read"


@pytest.mark.parametrize(
    "sql",
    [
        "INSERT INTO t VALUES (1)",
        "update t set a = 1",
        "DELETE FROM t",
        "CREATE TABLE t (a int)",
        "DROP TABLE t",
        "TRUNCATE TABLE t",
        "SET SESSION AUTOCOMMIT TO on",
        "COPY t FROM STDIN",
        "CALL f()",
        "MERGE INTO t USING s ON 1=1 WHEN MATCHED THEN DELETE",
        "-- select\nDROP TABLE t",
    ],
)
def test_CA_L8_02_modifications(sql):
    assert prepare(sql).kind == "write"


# ------------------------------------------------------------------ service sur connecteur simule
def make_service(limits=None, **conn_kwargs):
    connector = FakeConnector(["c"], **conn_kwargs)
    manager = ConnectionManager(connector=connector, lister=connector.lister)
    executor = Executor(manager)
    limits = limits or Limits()
    stats = StatsService(None, executor, limits)  # type: ignore[arg-type]
    return SqlService(executor, stats, limits), manager, connector


async def test_CA_L8_03_lecture_colonnes_lignes_et_troncature():
    service, manager, connector = make_service(row_count=5)
    res = await service.run("c", "SELECT n FROM t", rows=3)
    assert res["kind"] == "read" and res["message"] is None
    assert [c["name"] for c in res["columns"]] == ["n"]
    assert res["rows"] == [[0], [1], [2]] and res["rowCount"] == 3
    assert res["truncated"] is True and res["limit"] == 3
    full = await service.run("c", "SELECT n FROM t", rows=10)
    assert full["truncated"] is False and full["rowCount"] == 5
    assert (
        manager.open_write_session_names() == []
    )  # une lecture n'ouvre jamais de session d'ecriture
    assert connector.opened[0].commits == 0


async def test_CA_L8_03_plafond_de_lignes_sans_execution():
    service, _, connector = make_service(limits=Limits(sql_max_rows=50))
    for bad in (51, 0, True, "10"):
        with pytest.raises(ExplorerError) as exc:
            await service.run("c", "SELECT 1", rows=bad)
        assert exc.value.code in ("LIMIT_EXCEEDED", "INVALID_REQUEST")
    assert connector.opened == []  # aucune connexion ouverte
    assert (await service.run("c", "SELECT 1"))["limit"] == 1000


async def test_CA_L8_03_valeurs_serialisees_rt12():
    from jupyterlab_vertica_explorer.serialize import serialize_rows

    data, _ = serialize_rows([(None, Decimal("1.50"), "NULL")])
    assert data == [[None, "1.50", "NULL"]]


# ------------------------------------------------------------------ CA-L8-04 : modification
async def test_CA_L8_04_modification_sans_confirmation_n_execute_rien():
    service, manager, connector = make_service()
    with pytest.raises(ExplorerError) as exc:
        await service.run("c", "INSERT INTO t VALUES (1)")
    assert exc.value.code == "CONFIRMATION_REQUIRED" and exc.value.status == 409
    for flag in (False, "true", 1, None):
        with pytest.raises(ExplorerError) as exc:
            await service.run("c", "DROP TABLE t", confirm_write=flag)
        assert exc.value.code == "CONFIRMATION_REQUIRED"
    assert connector.opened == []  # ni session de lecture ni d'ecriture
    assert manager.open_write_session_names() == []


async def test_CA_L8_04_modification_confirmee_validee_sur_session_distincte():
    service, manager, connector = make_service()
    await service.run("c", "SELECT 1")  # ouvre la session de lecture
    res = await service.run("c", "UPDATE t SET a = 1", confirm_write=True)
    assert res["kind"] == "write" and res["message"]
    read, write = connector.opened
    assert read is not write
    assert write.commits == 1 and write.rollbacks == 0
    assert not any("READ ONLY" in sql for sql in write.executed)  # session non protegee : distincte
    assert any("READ ONLY" in sql for sql in read.executed)
    assert manager.open_write_session_names() == ["c"]
    assert manager.open_session_names() == ["c"]  # la session d'ecriture n'est pas une lecture
    await service.run("c", "SELECT 2")
    assert write.commits == 1  # la lecture n'a pas utilise la session d'ecriture
    assert not any("SELECT 2" in sql for sql in write.executed)


async def test_CA_L8_04_erreur_sql_annulee_et_message_de_la_base():
    service, _manager, connector = make_service()
    connector_conn_fail = "boum"
    await service.run("c", "INSERT INTO ok VALUES (1)", confirm_write=True)
    connector.opened[0].fail_on = connector_conn_fail
    with pytest.raises(ExplorerError) as exc:
        await service.run("c", "INSERT INTO boum VALUES (1)", confirm_write=True)
    assert exc.value.code == "QUERY_FAILED" and "Syntax error" in exc.value.message
    assert connector.opened[0].rollbacks == 1
    connector.opened[0].fail_on = None
    again = await service.run("c", "INSERT INTO ok VALUES (2)", confirm_write=True)
    assert again["kind"] == "write"  # la session d'ecriture reste utilisable


async def test_CA_L8_05_modifications_interdites_par_l_administrateur():
    service, manager, connector = make_service(limits=Limits(sql_allow_write=False))
    with pytest.raises(ExplorerError) as exc:
        await service.run("c", "DROP TABLE t", confirm_write=True)
    assert exc.value.code == "INVALID_REQUEST" and "VEXP_SQL_ALLOW_WRITE" in exc.value.message
    assert connector.opened == [] and manager.open_write_session_names() == []
    assert (await service.run("c", "SELECT 1"))["kind"] == "read"  # les lectures restent possibles


def test_CA_L8_05_variable_d_environnement(monkeypatch):
    monkeypatch.setenv("VEXP_SQL_ALLOW_WRITE", "0")
    assert Limits.from_env().sql_allow_write is False
    monkeypatch.setenv("VEXP_SQL_ALLOW_WRITE", "1")
    assert Limits.from_env().sql_allow_write is True
    monkeypatch.delenv("VEXP_SQL_ALLOW_WRITE")
    assert Limits.from_env().sql_allow_write is True


# ------------------------------------------------------------------ CA-L8-06 : sessions
async def test_CA_L8_06_les_deux_sessions_se_ferment_avec_la_connexion():
    service, manager, connector = make_service()
    await service.run("c", "SELECT 1")
    await service.run("c", "DELETE FROM t", confirm_write=True)
    assert len(connector.opened) == 2
    assert manager.close("c") is True
    assert all(conn.closed for conn in connector.opened)
    assert manager.open_session_names() == [] and manager.open_write_session_names() == []


async def test_CA_L8_06_inactivite_ferme_aussi_la_session_d_ecriture():
    clock = {"t": 0.0}
    connector = FakeConnector(["c"])
    manager = ConnectionManager(
        connector=connector, lister=connector.lister, clock=lambda: clock["t"], idle_timeout=10
    )
    executor = Executor(manager)
    limits = Limits()
    service = SqlService(executor, StatsService(None, executor, limits), limits)  # type: ignore[arg-type]
    await service.run("c", "DELETE FROM t", confirm_write=True)
    assert manager.open_write_session_names() == ["c"]
    clock["t"] = 100.0
    manager.close_idle()
    assert manager.open_write_session_names() == [] and connector.opened[0].closed


async def test_executor_refuse_une_ecriture_sans_le_drapeau_write():
    """RT-01 : seul le lot 8 (write=True) peut envoyer autre chose qu'une lecture."""
    service, _, _ = make_service()
    with pytest.raises(ExplorerError):
        await service._executor.execute("c", "DELETE FROM t", max_rows=1, timeout=5)


# ------------------------------------------------------------------ CA-L8-08 : statistiques
class StatsExecutor:
    """Simule la base pour /sql/stats : decrit les colonnes puis renvoie une ligne d'agregats."""

    def __init__(self, names, types):
        self.names, self.types = names, types
        self.queries: list[str] = []

    @contextlib.contextmanager
    def group(self, execution_id):
        yield

    async def execute(self, connection, sql, params=None, *, max_rows, timeout, **_):
        self.queries.append(sql)
        if sql.rstrip().endswith("LIMIT 0"):
            return ExecutionResult("x", self.names, [], False, list(self.types))
        # une ligne : COUNT(*), puis (nonNull, distinct, min, max, avg, stddev) numerique
        n_cols = max(1, len(self.names))
        row = (4,) + (4, 4, 1, 4, Decimal("2.5"), Decimal("1.29")) * n_cols
        return ExecutionResult("x", [], [row], False)


def stats_service(names=("id",), types=("Integer",)):
    ex = StatsExecutor(list(names), list(types))
    limits = Limits(stats_max_sample_rows=1000)
    return SqlService(ex, StatsService(None, ex, limits), limits), ex  # type: ignore[arg-type]


async def test_CA_L8_08_statistiques_du_resultat_en_table_derivee():
    service, ex = stats_service()
    res = await service.stats("c", "SELECT id FROM t ORDER BY id -- tri", sample_rows=100)
    assert res["mode"] == "sample" and res["sampleRows"] == 4 and res["exact"] is True
    assert [c["name"] for c in res["columns"]] == ["id"]
    assert res["columns"][0]["family"] == "numeric" and res["columns"][0]["nonNull"] == 4
    describe, compute = ex.queries
    assert describe == "SELECT * FROM (\nSELECT id FROM t ORDER BY id -- tri\n) AS q LIMIT 0"
    assert "FROM (SELECT" in compute and "LIMIT 100) AS sample" in compute
    assert re.search(r"\(\nSELECT id FROM t ORDER BY id -- tri\n\) AS q", compute)


async def test_CA_L8_08_refus_sans_requete():
    service, ex = stats_service()
    for sql in ("DELETE FROM t", "EXPLAIN SELECT 1", "SHOW x", "SELECT 1; SELECT 2", ""):
        with pytest.raises(ExplorerError):
            await service.stats("c", sql)
    for kwargs in ({"sample_rows": 5000}, {"mode": "full"}, {"mode": "autre"}):
        with pytest.raises(ExplorerError):
            await service.stats("c", "SELECT 1", **kwargs)
    assert ex.queries == []  # rien n'a ete emis


async def test_CA_L8_08_mode_complet_avec_confirmation_et_colonnes_en_double():
    service, ex = stats_service()
    res = await service.stats("c", "SELECT id FROM t", mode="full", confirm=True)
    assert res["mode"] == "full" and res["exact"] is True
    assert "LIMIT" not in ex.queries[-1].replace("LIMIT 0", "")


async def test_CA_L8_17_colonnes_homonymes_d_une_jointure():
    """CA-L8-17 : les colonnes de meme nom recoivent des noms distincts, sans erreur."""
    dup, ex = stats_service(names=("a", "A", "a", "a_2"), types=("Integer",) * 4)
    res = await dup.stats("c", "SELECT x.a, y.a FROM x JOIN y ON 1=1", sample_rows=10)
    names = [c["name"] for c in res["columns"]]
    assert len(set(n.lower() for n in names)) == 4 and names[0] == "a"
    compute = ex.queries[-1]
    assert re.search(r'\) AS q \("a", "[^"]+", "[^"]+", "a_2"\)', compute)
    # Sans homonymes, la requete n'est pas modifiee.
    ok, ex2 = stats_service(names=("a", "b"), types=("Integer", "Integer"))
    await ok.stats("c", "SELECT a, b FROM t", sample_rows=10)
    assert ") AS q (" not in ex2.queries[-1]


# ------------------------------------------------------------------ API
@pytest.fixture
def api(jp_web_app):
    service, manager, connector = make_service(row_count=2)
    state = handlers.ExplorerState(manager=manager)
    state.sql = service
    handlers.setup_route_handlers(jp_web_app, state)
    return connector


async def post(jp_fetch, path, body):
    r = await jp_fetch("vertica-explorer", "api", "sql", path, method="POST", body=json.dumps(body))
    return json.loads(r.body)


async def test_api_sql_run_et_erreurs(jp_fetch, api):
    ok = await post(jp_fetch, "run", {"connection": "c", "sql": "SELECT n FROM t", "rows": 5})
    assert ok["kind"] == "read" and ok["rowCount"] == 2
    cases = [
        ({"connection": "c", "sql": "DROP TABLE t"}, 409, "CONFIRMATION_REQUIRED"),
        ({"connection": "c", "sql": "SELECT 1; SELECT 2"}, 400, "INVALID_REQUEST"),
        ({"connection": "c", "sql": "SELECT 1", "rows": 10**9}, 400, "LIMIT_EXCEEDED"),
        ({"sql": "SELECT 1"}, 400, "INVALID_REQUEST"),
    ]
    for body, status, code in cases:
        with pytest.raises(HTTPClientError) as exc:
            await post(jp_fetch, "run", body)
        assert exc.value.code == status, body
        assert json.loads(exc.value.response.body)["code"] == code
    done = await post(
        jp_fetch, "run", {"connection": "c", "sql": "DELETE FROM t", "confirmWrite": True}
    )
    assert done["kind"] == "write"


# ------------------------------------------------------------------ C8 : jusqu'a l'executeur
LECTURES_AVEC_POINT_VIRGULE = [
    "SELECT 'a;b'",
    "SELECT 'a;b';",
    'SELECT 1 AS "a;b"',
    "SELECT $$a;b$$",
    "SELECT $x$a;b$x$",
    "SELECT 1 -- a;b",
    "SELECT /* a;b */ 1",
    "-- commentaire\nSELECT 'x;y'",
    "SELECT 'it''s; ok'",
]


@pytest.mark.parametrize("sql", LECTURES_AVEC_POINT_VIRGULE)
async def test_CA_L8_01_un_point_virgule_dans_un_litteral_passe_jusqu_a_l_execution(sql):
    """CA-L8-01 (rapport TI n°5, C8) : l'executeur ne refuse plus ces lectures."""
    service, _, connector = make_service()
    res = await service.run("c", sql)
    assert res["kind"] == "read"
    assert connector.opened[0].executed[-1].strip().rstrip(";") == prepare(sql).sql


async def test_CA_L8_01_les_statistiques_acceptent_aussi_ces_requetes():
    service, ex = stats_service()
    res = await service.stats("c", "SELECT 'a;b' AS t, 1 -- fin; de ligne", sample_rows=10)
    assert res["mode"] == "sample"
    assert any("'a;b'" in q for q in ex.queries)


@pytest.mark.parametrize(
    "sql", ["SELECT 1; DROP TABLE t", "SELECT 'a';SELECT 2", "SELECT 1 -- x\n; SELECT 2"]
)
async def test_CA_L1_19_un_point_virgule_hors_litteral_reste_refuse(sql):
    service, _, connector = make_service()
    with pytest.raises(ExplorerError):
        await service.run("c", sql)
    with pytest.raises(ExplorerError):
        assert_read_only(sql)
    assert connector.opened == []


def test_CA_L1_19_assert_read_only_et_litteraux():
    for sql in LECTURES_AVEC_POINT_VIRGULE:
        assert_read_only(sql)
    for sql in ("DROP TABLE t", "-- select\nDROP TABLE t", "/* SELECT */ DELETE FROM t"):
        with pytest.raises(ExplorerError):
            assert_read_only(sql)


async def test_C8_api_sql_run_de_bout_en_bout(jp_fetch, api):
    for sql in LECTURES_AVEC_POINT_VIRGULE:
        body = await post(jp_fetch, "run", {"connection": "c", "sql": sql, "rows": 5})
        assert body["kind"] == "read", sql
