"""Tests du lot 31 : chargement d'un fichier local dans Vertica (base simulee)."""

from __future__ import annotations

import bz2
import contextlib
import gzip
import json
import os
from pathlib import Path
from typing import Any

import pytest
import zstandard
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import ExecutionResult, Executor, LoadJob
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.loadfile import (
    FileKind,
    LoadColumn,
    LoadService,
    analyze,
    build_statements,
    check_file,
    detect_kind,
    infer_type,
    parse_columns,
    sql_literal,
)

LIMITS = Limits()


def write(path: Path, content: str | bytes) -> str:
    path.write_bytes(content.encode() if isinstance(content, str) else content)
    return str(path)


# ------------------------------------------------------------------ CA-L31-01
@pytest.mark.parametrize(
    ("name", "kind", "compression"),
    [
        ("a.csv", "csv", None),
        ("A.CSV", "csv", None),
        ("a.tsv", "csv", None),
        ("a.csv.gz", "csv", "GZIP"),
        ("a.txt.bz2", "csv", "BZIP"),
        ("a.csv.zst", "csv", "ZSTD"),
    ],
)
def test_CA_L31_01_formats_reconnus(name, kind, compression):
    assert detect_kind(name) == FileKind(kind, compression)


@pytest.mark.parametrize("name", ["a.xlsx", "a.zip", "a", "a.gz", "a.json", "a.parquet"])
def test_CA_L31_01_formats_refuses(name):
    with pytest.raises(ExplorerError) as exc:
        detect_kind(name)
    assert exc.value.code == "INVALID_REQUEST"


def test_CA_L31_01_taille_et_fichier_inconnu(tmp_path):
    path = write(tmp_path / "a.csv", "x" * 50)
    assert check_file(path, Limits(load_max_bytes=50)) == 50
    with pytest.raises(ExplorerError) as exc:
        check_file(path, Limits(load_max_bytes=49))
    assert exc.value.code == "LIMIT_EXCEEDED"
    with pytest.raises(ExplorerError) as exc:
        check_file(str(tmp_path / "absent.csv"), LIMITS)
    assert exc.value.code == "OBJECT_NOT_FOUND"
    with pytest.raises(ExplorerError):
        check_file(str(tmp_path), LIMITS)  # un dossier n'est pas un fichier


# ------------------------------------------------------------------ CA-L31-02
CSV = "id;nom;montant;jour\n1;Ana;10,5;2026-01-02\n2;Bob;3,25;2026-01-03\n"


def test_CA_L31_02_devine_separateur_et_entete(tmp_path):
    path = write(tmp_path / "a.csv", "id,nom,note\n1,Ana,12.5\n2,Bob,7.25\n")
    result = analyze(path, "a.csv", LIMITS)
    assert result["delimiter"] == "," and result["header"] is True
    assert [c["name"] for c in result["columns"]] == ["id", "nom", "note"]
    assert result["columns"][0]["type"] == "INTEGER"
    assert result["rows"] == [["1", "Ana", "12.5"], ["2", "Bob", "7.25"]]
    assert result["sampleComplete"] is True and result["recordTerminator"] == "\n"
    pv = analyze(write(tmp_path / "b.csv", CSV), "b.csv", LIMITS)
    assert pv["delimiter"] == ";"
    tab = analyze(write(tmp_path / "c.tsv", "a\tb\n1\t2\n"), "c.tsv", LIMITS)
    assert tab["delimiter"] == "\t"


def test_CA_L31_02_sans_entete_et_options_imposees(tmp_path):
    path = write(tmp_path / "a.csv", "1,2\n3,4\n")
    guessed = analyze(path, "a.csv", LIMITS)
    assert guessed["header"] is False
    assert [c["name"] for c in guessed["columns"]] == ["col_1", "col_2"]
    forced = analyze(path, "a.csv", LIMITS, header=True)
    assert [c["name"] for c in forced["columns"]] == ["1", "2"]
    one = analyze(path, "a.csv", LIMITS, delimiter=";", header=False)
    assert len(one["columns"]) == 1 and one["rows"][0] == ["1,2"]


def test_CA_L31_02_bom_crlf_et_compressions(tmp_path):
    bom = analyze(write(tmp_path / "a.csv", b"\xef\xbb\xbfid,x\r\n1,a\r\n"), "a.csv", LIMITS)
    assert "bom" in bom["warnings"] and bom["recordTerminator"] == "\r\n"
    assert bom["columns"][0]["name"] == "id"
    raw = b"id,x\n1,a\n2,b\n"
    gz = tmp_path / "a.csv.gz"
    gz.write_bytes(gzip.compress(raw))
    bz = tmp_path / "a.csv.bz2"
    bz.write_bytes(bz2.compress(raw))
    zs = tmp_path / "a.csv.zst"
    zs.write_bytes(zstandard.ZstdCompressor().compress(raw))
    for name, path in (("a.csv.gz", gz), ("a.csv.bz2", bz), ("a.csv.zst", zs)):
        out = analyze(str(path), name, LIMITS)
        assert out["compression"] in ("GZIP", "BZIP", "ZSTD") and out["sampledRows"] == 2


def test_CA_L31_02_non_utf8_vide_et_lignes_inegales(tmp_path):
    with pytest.raises(ExplorerError) as exc:
        analyze(write(tmp_path / "a.csv", "é;b\n".encode("latin-1") * 3), "a.csv", LIMITS)
    assert exc.value.code == "INVALID_REQUEST"
    with pytest.raises(ExplorerError):
        analyze(write(tmp_path / "v.csv", ""), "v.csv", LIMITS)
    ragged = analyze(write(tmp_path / "r.csv", "a,b,c\n1,2\n3,4,5\n"), "r.csv", LIMITS)
    assert "ragged" in ragged["warnings"]
    quoted = analyze(write(tmp_path / "q.csv", 'a,b\n"x,1","y ""z"""\n'), "q.csv", LIMITS)
    assert quoted["rows"] == [["x,1", 'y "z"']]


def test_CA_L31_02_noms_de_colonnes_nettoyes_et_parquet_refuse(tmp_path):
    path = write(tmp_path / "a.csv", "id,,ID, nom  \n1,2,3,4\n")
    names = [c["name"] for c in analyze(path, "a.csv", LIMITS, header=True)["columns"]]
    assert names == ["id", "col_2", "ID_2", "nom"]
    with pytest.raises(ExplorerError):
        analyze(write(tmp_path / "a.parquet", b"PAR1"), "a.parquet", LIMITS)


# ------------------------------------------------------------------ CA-L31-03
@pytest.mark.parametrize(
    ("values", "expected"),
    [
        (["1", "-2", "30"], "INTEGER"),
        (["1", "", "3"], "INTEGER"),
        (["007", "8"], "VARCHAR(80)"),  # zeros de tete : texte
        (["1.5", "22.25"], "NUMERIC(7,2)"),  # 2 + 2 chiffres + 3 de marge ; echelle 2
        (["1", "2.5"], "NUMERIC(5,1)"),
        (["true", "False"], "BOOLEAN"),
        (["2026-01-02", "2026-12-31"], "DATE"),
        (["2026-13-02"], "VARCHAR(80)"),  # date impossible
        (["2026-01-02 10:11:12", "2026-01-02 10:11:12.5"], "TIMESTAMP"),
        (["2026-01-02 10:11:12+01"], "TIMESTAMPTZ"),
        (["2026-01-02T10:11:12"], "VARCHAR(80)"),
        (["1", "a"], "VARCHAR(80)"),
        (["x" * 100], "VARCHAR(200)"),
        (["é" * 50], "VARCHAR(200)"),  # octets, pas caracteres
        (["x" * 40000], "VARCHAR(65000)"),
        (["12345678901234567890"], "NUMERIC(38,0)"),
        (["1" * 40], "VARCHAR(80)"),
    ],
)
def test_CA_L31_03_inference_de_types(values, expected):
    assert infer_type(values, "")[0] == expected


def test_CA_L31_03_colonne_vide_marque_null_et_nombre_trop_large():
    assert infer_type(["", ""], "") == ("VARCHAR(80)", "empty_column")
    assert infer_type(["NA", "5", "NA"], "NA")[0] == "INTEGER"
    assert infer_type(["1." + "1" * 20], "") == ("VARCHAR(80)", "number_too_wide")


# ------------------------------------------------------------------ CA-L31-04
COLS = [LoadColumn("id", "INTEGER"), LoadColumn('na"me', "VARCHAR(80)")]


def build(**over: Any) -> tuple[str | None, str, str | None]:
    base: dict[str, Any] = {
        "schema": "ventes",
        "table": "clients",
        "mode": "create",
        "columns": COLS,
        "kind": FileKind("csv", None),
        "delimiter": ",",
        "quote": '"',
        "null": "",
        "header": True,
        "terminator": "\n",
        "reject_max": 100,
    }
    base.update(over)
    return build_statements(**base)


def test_CA_L31_04_creation_et_copy():
    create, copy, drop = build()
    assert (
        create
        == 'CREATE TABLE "ventes"."clients" (\n    "id" INTEGER,\n    "na""me" VARCHAR(80)\n)'
    )
    assert drop == 'DROP TABLE IF EXISTS "ventes"."clients"'
    assert copy == (
        'COPY "ventes"."clients" ("id", "na""me") FROM STDIN\n'
        "DELIMITER ','\nENCLOSED BY '\"'\nNO ESCAPE\nNULL ''\nSKIP 1\nREJECTMAX 100"
    )


def test_CA_L31_04_options_du_copy():
    _, copy, _ = build(
        mode="append",
        kind=FileKind("csv", "GZIP"),
        delimiter="\t",
        terminator="\r\n",
        quote="",
        null="NA",
        header=False,
        reject_max=0,
    )
    assert "FROM STDIN\nGZIP\n" in copy
    assert "DELIMITER E'\\t'" in copy and "RECORD TERMINATOR E'\\r\\n'" in copy
    assert "ENCLOSED BY" not in copy and "SKIP 1" not in copy
    assert copy.endswith("NULL 'NA'\nABORT ON ERROR")
    create, _, drop = build(mode="append")
    assert create is None and drop is None


def test_CA_L31_04_litteraux():
    assert sql_literal("it's") == "'it''s'"
    assert sql_literal("a\\b") == "E'a\\\\b'"
    with pytest.raises(ExplorerError):
        sql_literal("a\x00b")


# ------------------------------------------------------------------ CA-L31-05
class FakeExecutor:
    def __init__(self, loaded: int = 3, rejected: int = 1) -> None:
        self.calls: list[dict[str, Any]] = []
        self.result = (loaded, rejected)

    async def execute(self, connection: str, sql: str, **kwargs: Any) -> ExecutionResult:
        self.calls.append({"connection": connection, "sql": sql, **kwargs})
        return ExecutionResult(kwargs["execution_id"], ["loaded", "rejected"], [self.result], False)


def service(**limits: Any) -> tuple[LoadService, FakeExecutor]:
    executor = FakeExecutor()
    return LoadService(executor, Limits(**limits)), executor  # type: ignore[arg-type]


def body(_unused: str = "", **over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "connection": "c",
        "mode": "create",
        "schema": "ventes",
        "table": "clients",
        "columns": [{"name": "id", "type": "integer"}, {"name": "n", "type": "varchar(40)"}],
        "delimiter": ",",
        "confirmWrite": True,
        "executionId": "abcdefgh-1",
    }
    base.update(over)
    return base


async def test_CA_L31_05_refus(tmp_path):
    path = write(tmp_path / "a.csv", "id,n\n1,a\n")
    svc, executor = service()
    refus = [
        body(path, columns=[{"name": "id", "type": "INTEGER); DROP TABLE x; --"}]),
        body(path, columns=[{"name": "id", "type": "geometry"}]),
        body(path, columns=[]),
        body(path, mode="replace"),
        body(path, delimiter="x"),
        body(path, quote="!"),
        body(path, null="x" * 30),
        body(path, rejectMax=-1),
        body(path, rejectMax=10**7),
        body(path, schema=None),
        body(path, recordTerminator="\r"),
    ]
    for case in refus:
        with pytest.raises(ExplorerError) as exc:
            await svc.load("c", path, "a.csv", case)
        assert exc.value.code == "INVALID_REQUEST", case
    with pytest.raises(ExplorerError) as exc:
        await svc.load("c", path, "a.csv", body(path, confirmWrite=False))
    assert exc.value.code == "CONFIRMATION_REQUIRED"
    with pytest.raises(ExplorerError):
        await svc.load("c", path, "a.csv", body(path, confirmWrite="true"))
    with pytest.raises(ExplorerError) as exc:
        await svc.load("c", str(tmp_path / "a.csv"), "a.parquet", body(path))  # Parquet refuse
    assert exc.value.code == "INVALID_REQUEST"
    assert executor.calls == []  # rien n'a ete execute
    ro, executor2 = service(sql_allow_write=False)
    with pytest.raises(ExplorerError):
        await ro.load("c", path, "a.csv", body(path))
    assert executor2.calls == []


def test_CA_L31_05_types_normalises():
    cols = parse_columns([{"name": "a", "type": " numeric( 10 , 2 ) "}], "create")
    assert cols == [LoadColumn("a", "NUMERIC(10,2)")]
    assert parse_columns([{"name": "a", "type": "nimportequoi"}], "append") == [LoadColumn("a")]


async def test_CA_L31_05_chargement_reussi_et_dry_run(tmp_path):
    path = write(tmp_path / "a.csv", "id,n\n1,a\n")
    svc, executor = service()
    dry = await svc.load("c", path, "a.csv", body(path, dryRun=True, confirmWrite=False))
    assert dry["createSql"].startswith("CREATE TABLE") and "FROM STDIN" in dry["copySql"]
    assert executor.calls == []
    out = await svc.load("c", path, "a.csv", body(path))
    assert (out["loaded"], out["rejected"], out["created"]) == (3, 1, True)
    call = executor.calls[0]
    assert call["write"] is True and call["connection"] == "c"
    job = call["load"]
    assert isinstance(job, LoadJob) and job.path == path and job.create_sql
    assert "integer" not in job.create_sql and "INTEGER" in job.create_sql


# ------------------------------------------------------------------ CA-L31-06
class CopyCursor:
    def __init__(self, conn: CopyConnection) -> None:
        self.conn = conn

    def execute(self, sql: str) -> None:
        self.conn.log.append(("execute", sql))

    def copy(self, sql: str, source: Any) -> None:
        data = source.read()
        self.conn.log.append(("copy", sql, data))
        if self.conn.fail_copy:
            raise RuntimeError("Reject limit exceeded")

    def fetchone(self) -> tuple[int, int]:
        return (7, 2)

    def close(self) -> None:
        pass


class CopyConnection:
    def __init__(self, fail_copy: bool = False) -> None:
        self.fail_copy = fail_copy
        self.log: list[tuple[Any, ...]] = []

    def cursor(self) -> CopyCursor:
        return CopyCursor(self)

    def commit(self) -> None:
        self.log.append(("commit",))

    def rollback(self) -> None:
        self.log.append(("rollback",))


class FakeSession:
    def __init__(self, conn: CopyConnection) -> None:
        self.conn = conn


def test_CA_L31_06_flux_et_validation(tmp_path):
    path = write(tmp_path / "a.csv", "id\n1\n")
    conn = CopyConnection()
    job = LoadJob(path, "COPY x FROM STDIN", "CREATE TABLE x (a INTEGER)", "DROP TABLE x")
    columns, rows, more, _ = Executor._blocking_load(FakeSession(conn), job)  # type: ignore[arg-type]
    assert columns == ["loaded", "rejected"] and rows == [(7, 2)] and more is False
    kinds = [entry[0] for entry in conn.log]
    assert kinds == ["execute", "copy", "execute", "commit"]
    assert conn.log[1][2] == b"id\n1\n"


def test_CA_L31_06_echec_annule_et_supprime_la_table_creee(tmp_path):
    path = write(tmp_path / "a.csv", "id\n1\n")
    conn = CopyConnection(fail_copy=True)
    job = LoadJob(path, "COPY x FROM STDIN", "CREATE TABLE x (a INTEGER)", "DROP TABLE x")
    with pytest.raises(RuntimeError):
        Executor._blocking_load(FakeSession(conn), job)  # type: ignore[arg-type]
    assert ("rollback",) in conn.log
    assert ("execute", "DROP TABLE x") in conn.log
    # Ajout dans une table existante : rien a supprimer.
    conn2 = CopyConnection(fail_copy=True)
    with pytest.raises(RuntimeError):
        Executor._blocking_load(FakeSession(conn2), LoadJob(path, "COPY x FROM STDIN"))  # type: ignore[arg-type]
    assert [entry[0] for entry in conn2.log] == ["copy", "rollback"]


# ------------------------------------------------------------------ CA-L31-07
@pytest.fixture
def api(jp_web_app):
    state = handlers.ExplorerState()
    state.load = LoadService(FakeExecutor(), LIMITS)  # type: ignore[arg-type]
    handlers.setup_route_handlers(jp_web_app, state)


async def post(jp_fetch, *route: str, body: dict[str, Any]):
    return await jp_fetch("vertica-explorer", "api", *route, method="POST", body=json.dumps(body))


async def test_CA_L31_07_analyse_et_dry_run(api, jp_fetch, jp_root_dir):
    Path(jp_root_dir, "d.csv").write_text("id,nom\n1,Ana\n2,Bob\n")
    res = await post(jp_fetch, "load", "analyze", body={"path": "d.csv"})
    data = json.loads(res.body)
    assert data["delimiter"] == "," and data["rows"][0] == ["1", "Ana"]
    assert data["maxBytes"] == LIMITS.load_max_bytes
    res = await post(
        jp_fetch,
        "load",
        body=body("d.csv", path="d.csv", dryRun=True, confirmWrite=False),
    )
    assert "CREATE TABLE" in json.loads(res.body)["createSql"]


async def test_CA_L31_07_chemin_hors_racine_ou_masque(api, jp_fetch, jp_root_dir, tmp_path):
    outside = tmp_path.parent / "secret.csv"
    outside.write_text("a,b\n1,2\n")
    Path(jp_root_dir, ".cache.csv").write_text("a,b\n1,2\n")
    with contextlib.suppress(OSError):
        os.symlink(outside, Path(jp_root_dir, "lien.csv"))
    for path in ["../secret.csv", "..%2Fsecret.csv", "lien.csv", ".cache.csv", "", "absent.csv"]:
        with pytest.raises(HTTPClientError) as exc:
            await post(jp_fetch, "load", "analyze", body={"path": path})
        assert exc.value.code in (400, 404), path
    with pytest.raises(HTTPClientError) as exc:
        await post(jp_fetch, "load", body=body("x", path="d.csv", confirmWrite=False))
    assert exc.value.code in (400, 404, 409)
