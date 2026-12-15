"""Tests du lot 6 (backend) : serialisation, plafonds, SQL emis, API."""

from __future__ import annotations

import ast
import datetime as dt
import json
import pathlib
import re
import uuid
from decimal import Decimal

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import catalog, handlers
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import ExecutionResult, assert_read_only
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.preview import PreviewService
from jupyterlab_vertica_explorer.serialize import serialize_rows, serialize_value
from jupyterlab_vertica_explorer.sqlgen import build_preview_sql

from .test_catalog import CatalogueData, FakeExecutor, make_catalog

PKG = pathlib.Path(handlers.__file__).parent


# ------------------------------------------------------------------ serialisation
def test_CA_L6_06_null_distinct_de_la_chaine_NULL():
    assert serialize_value(None) == (None, False)
    assert serialize_value("NULL") == ("NULL", False)
    out, _ = serialize_rows([(None, "NULL")])
    assert json.loads(json.dumps(out)) == [[None, "NULL"]]


def test_CA_L6_06_decimal_de_30_chiffres_conserve_en_chaine():
    d = Decimal("123456789012345678901234567890.123456")
    value, cut = serialize_value(d)
    assert value == "123456789012345678901234567890.123456" and cut is False
    assert serialize_value(Decimal("1E+3"))[0] == "1000"  # jamais de notation avec exposant


def test_CA_L6_06_grands_entiers_en_chaine_petits_en_nombre():
    assert serialize_value(2**53 - 1) == (2**53 - 1, False)
    assert serialize_value(2**63 - 1) == (str(2**63 - 1), False)
    assert serialize_value(-(2**60)) == (str(-(2**60)), False)
    assert serialize_value(True) == (True, False)


def test_CA_L6_06_dates_en_iso_8601():
    assert serialize_value(dt.date(2026, 11, 26))[0] == "2026-11-26"
    assert serialize_value(dt.datetime(2026, 11, 26, 7, 5, 3))[0] == "2026-11-26T07:05:03"
    aware = dt.datetime(2026, 11, 26, 7, 5, 3, tzinfo=dt.UTC)
    assert serialize_value(aware)[0] == "2026-11-26T07:05:03+00:00"
    assert serialize_value(dt.time(7, 5, 3))[0] == "07:05:03"


def test_CA_L6_06_binaire_en_hexadecimal_tronque():
    assert serialize_value(b"\x00\xffAB") == ("00ff4142", False)
    value, cut = serialize_value(bytes(range(256)) * 10)
    assert len(value) == 1000 and cut is True


def test_CA_L6_06_texte_de_5000_caracteres_tronque_a_1000_avec_indication():
    value, cut = serialize_value("x" * 5000)
    assert len(value) == 1000 and cut is True
    assert serialize_value("x" * 1000) == ("x" * 1000, False)
    out, truncated = serialize_rows([("ok", "y" * 5000), ("z", "w")])
    assert truncated == [[0, 1]] and len(out[0][1]) == 1000


def test_RT_12_flottants_non_finis_et_autres_types():
    assert serialize_value(float("nan")) == ("NaN", False)
    assert serialize_value(float("-inf")) == ("-Infinity", False)
    assert serialize_value(1.5) == (1.5, False)
    ident = uuid.UUID("12345678-1234-5678-1234-567812345678")
    assert serialize_value(ident)[0] == str(ident)
    assert json.dumps(serialize_rows([(Decimal("1.5"), dt.date(2026, 1, 1), b"a")])[0])


# ------------------------------------------------------------------ plafonds et SQL
def make_service(rows=None, limits=None):
    donnees = CatalogueData(
        schemas=[("public", False)],
        tables=[("public", "clients")],
        views=[],
        columns=[
            ("public", "clients", "id", "int", False, 1),
            ("public", "clients", "nom", "varchar(80)", True, 2),
        ],
        view_columns=[],
    )
    _, ex = make_catalog(catalogue=donnees)

    class Exec(FakeExecutor):
        async def execute(self, connection, sql, params=None, *, max_rows, timeout, **kw):
            self.calls.append((sql, params, max_rows))
            self.timeouts = [*getattr(self, "timeouts", []), timeout]
            self.ids = [*getattr(self, "ids", []), kw.get("execution_id")]
            data = rows if rows is not None else [(1, "Dupont"), (2, None)]
            return ExecutionResult("x", ["id", "nom"], data[:max_rows], truncated=False)

    ex2 = Exec(lambda sql, p: [])
    cat2 = catalog.Catalog(ex)
    # Le catalogue utilise le premier faux executeur, l'apercu le second.
    return PreviewService(cat2, ex2, limits or Limits()), ex, ex2


async def test_CA_L6_02_au_dela_du_plafond_aucune_requete_emise():
    """CA-L6-02 : LIMIT_EXCEEDED sans requete (ni catalogue, ni apercu)."""
    service, ex_catalogue, ex_apercu = make_service(limits=Limits(preview_max_rows=1000))
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "clients", 1001)
    assert exc.value.code == "LIMIT_EXCEEDED"
    assert ex_catalogue.calls == [] and ex_apercu.calls == []


@pytest.mark.parametrize("mauvais", [0, -5, 1.5, "10", True, None])
async def test_rows_invalide(mauvais):
    service, ex_catalogue, ex_apercu = make_service()
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "clients", mauvais)
    assert exc.value.code == "INVALID_REQUEST"
    assert ex_catalogue.calls == [] and ex_apercu.calls == []


async def test_CA_L6_05_sql_exact_et_identifiants_revalides():
    """CA-L6-05 : SELECT * FROM "s"."t" LIMIT n ; objet revalide contre le catalogue."""
    assert build_preview_sql("s", "t", 5) == 'SELECT * FROM "s"."t" LIMIT 5'
    assert build_preview_sql('a"b', "Mes T", 1) == 'SELECT * FROM "a""b"."Mes T" LIMIT 1'
    service, ex_catalogue, ex_apercu = make_service()
    res = await service.preview("c", "public", "clients", 50)
    assert ex_apercu.calls[0][0] == 'SELECT * FROM "public"."clients" LIMIT 50'
    assert ex_apercu.calls[0][2] == 50  # borne de lignes du moteur
    assert ex_catalogue.calls, "le catalogue est consulte pour revalider l'objet"
    assert res["columns"] == [
        {"name": "id", "type": "int"},
        {"name": "nom", "type": "varchar(80)"},
    ]
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "absent", 10)
    assert exc.value.code == "OBJECT_NOT_FOUND"
    assert len(ex_apercu.calls) == 1  # rien n'est execute pour un objet inconnu


async def test_apercu_reponse_et_timeout_et_identifiant():
    service, _, ex = make_service(rows=[(1, "x" * 2000), (2, None)])
    res = await service.preview(
        "c", "public", "clients", 2, timeout_seconds=7, execution_id="abcdefgh-1"
    )
    assert res["rowCount"] == 2 and res["limit"] == 2
    assert res["rows"][1] == [2, None] and res["truncatedCells"] == [[0, 1]]
    assert res["executionId"] == "abcdefgh-1" and ex.ids == ["abcdefgh-1"]
    assert ex.timeouts == [7.0] and isinstance(res["elapsedMs"], int)
    default = await service.preview("c", "public", "clients", 1)
    assert ex.timeouts[-1] == 1800.0 and re.fullmatch(r"[0-9a-f]{32}", default["executionId"])


@pytest.mark.parametrize("mauvais", [0, -1, "x", True])
async def test_timeout_invalide_et_trop_grand(mauvais):
    service, _, _ = make_service()
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "clients", 1, timeout_seconds=mauvais)
    assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "clients", 1, timeout_seconds=1801)
    assert exc.value.code == "LIMIT_EXCEEDED"
    with pytest.raises(ExplorerError):
        await service.preview("c", "public", "clients", 1, execution_id="../etc")


# ------------------------------------------------------------------ RT-01 : analyse du code
FORBIDDEN = re.compile(
    r"^\s*(INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|DROP\s+\w+|CREATE\s+\w+|ALTER\s+\w+"
    r"|TRUNCATE\s+TABLE|COPY\s+\S+|GRANT\s|REVOKE\s|MERGE\s+INTO)",
    re.I,
)


def test_CA_L6_11_aucun_chemin_ne_construit_autre_chose_qu_un_select():
    """CA-L6-11 : analyse des litteraux SQL des modules et du SQL d'apercu genere."""
    for fichier in PKG.glob("*.py"):
        if fichier.name == "loadfile.py":
            continue  # seule exception : CREATE TABLE et COPY du lot 31 (D-126), testes a part
        tree = ast.parse(fichier.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                assert not FORBIDDEN.match(node.value), (fichier.name, node.value[:60])
    for rows in (1, 100, 1000):
        sql = build_preview_sql("public", "t", rows)
        assert_read_only(sql)
        assert sql.startswith("SELECT * FROM ")


# ------------------------------------------------------------------ API
@pytest.fixture
def api(jp_web_app):
    service, _, _ = make_service()
    state = handlers.ExplorerState()
    state.preview = service
    handlers.setup_route_handlers(jp_web_app, state)


async def post(jp_fetch, body):
    raw = body if isinstance(body, str) else json.dumps(body)
    return await jp_fetch("vertica-explorer", "api", "preview", method="POST", body=raw)


async def test_api_preview(jp_fetch, api):
    r = await post(
        jp_fetch, {"connection": "C", "schema": "public", "object": "clients", "rows": 2}
    )
    body = json.loads(r.body)
    assert body["rowCount"] == 2 and body["columns"][0] == {"name": "id", "type": "int"}
    assert set(body) == {
        "executionId",
        "columns",
        "rows",
        "rowCount",
        "limit",
        "offset",
        "truncatedCells",
        "elapsedMs",
    }


async def test_api_preview_erreurs(jp_fetch, api):
    base = {"connection": "C", "schema": "public", "object": "clients"}
    cas = [
        ({**base, "rows": 5_000_000}, 400),  # LIMIT_EXCEEDED
        ({**base, "rows": 0}, 400),
        ({**base, "rows": 5, "timeoutSeconds": 2000}, 400),
        ({**base, "rows": 5, "executionId": "!"}, 400),
        ({"schema": "public", "object": "clients"}, 400),
        ("pas du json", 400),
        ({**base, "object": "absent", "rows": 5}, 404),
    ]
    for body, code in cas:
        with pytest.raises(HTTPClientError) as exc:
            await post(jp_fetch, body)
        assert exc.value.code == code, body


# ------------------------------------------------------------------ lignes suivantes (EXG-L6-13)
async def test_CA_L6_17_offset_dans_le_sql_et_dans_la_reponse():
    """CA-L6-17 : LIMIT n, puis LIMIT n OFFSET k ; la reponse renvoie l'offset."""
    assert build_preview_sql("s", "t", 5, 0) == 'SELECT * FROM "s"."t" LIMIT 5'
    assert build_preview_sql("s", "t", 5, 10) == 'SELECT * FROM "s"."t" LIMIT 5 OFFSET 10'
    service, _, ex_apercu = make_service()
    first = await service.preview("c", "public", "clients", 50)
    assert first["offset"] == 0
    assert ex_apercu.calls[-1][0] == 'SELECT * FROM "public"."clients" LIMIT 50'
    second = await service.preview("c", "public", "clients", 50, offset=100)
    assert second["offset"] == 100
    assert ex_apercu.calls[-1][0] == 'SELECT * FROM "public"."clients" LIMIT 50 OFFSET 100'
    assert_read_only(ex_apercu.calls[-1][0])


@pytest.mark.parametrize("mauvais", [-1, 1.5, "10", True, [1]])
async def test_CA_L6_17_offset_invalide_refuse_sans_requete(mauvais):
    service, ex_catalogue, ex_apercu = make_service()
    with pytest.raises(ExplorerError) as exc:
        await service.preview("c", "public", "clients", 10, offset=mauvais)
    assert exc.value.code == "INVALID_REQUEST"
    assert ex_catalogue.calls == [] and ex_apercu.calls == []
    with pytest.raises(ExplorerError):
        build_preview_sql("s", "t", 5, mauvais)  # type: ignore[arg-type]


async def test_CA_L6_17_api_accepte_offset(jp_fetch, api):
    body = {"connection": "c", "schema": "public", "object": "clients", "rows": 5, "offset": 20}
    r = await jp_fetch("vertica-explorer", "api", "preview", method="POST", body=json.dumps(body))
    assert json.loads(r.body)["offset"] == 20
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer",
            "api",
            "preview",
            method="POST",
            body=json.dumps({**body, "offset": -5}),
        )
    assert exc.value.code == 400
