"""Fixtures partagees des tests d'integration (Vertica reel) : schema temporaire et catalogue."""

from __future__ import annotations

import contextlib
import uuid

import pytest

from jupyterlab_vertica_explorer.catalog import Catalog
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.execution import Executor
from jupyterlab_vertica_explorer.sqlgen import quote_ident

PAGE = 200
DIFFICULT = ["Mon Table", 'guil"lemet', "MAJUSCULES", "select", "accentué", "100%_pur"]


@pytest.fixture(scope="session")
def fixture_schema(vertica_connection_name):
    from jupyterlab_vertica_explorer.connection_file import vertica_connection

    schema = f"vexp_test_{uuid.uuid4().hex[:10]}"
    conn = vertica_connection(vertica_connection_name)
    cur = conn.cursor()
    try:
        cur.execute(f"CREATE SCHEMA {quote_ident(schema)}")
    except Exception as exc:
        conn.close()
        pytest.skip(f"Création de schéma impossible ({type(exc).__name__}) : voir Q-17")
    s = quote_ident(schema)
    try:
        cur.execute(
            f"CREATE TABLE {s}.types_varies (id INT NOT NULL, nom VARCHAR(80), montant "
            "NUMERIC(18,3), jour DATE, ts TIMESTAMP, ok BOOLEAN, bin VARBINARY(10))"
        )
        cur.execute(f"CREATE TABLE {s}.vide (a INT)")
        cur.execute(f"CREATE VIEW {s}.vue_types AS SELECT id, nom FROM {s}.types_varies")
        wide = ", ".join(f"c{i} INT" for i in range(250))
        cur.execute(f"CREATE TABLE {s}.large ({wide})")
        for name in DIFFICULT:
            cur.execute(f"CREATE TABLE {s}.{quote_ident(name)} (x INT)")
        cur.execute(f"CREATE SCHEMA {quote_ident(schema + '_page')}")
        for i in range(PAGE * 2 + 50):
            cur.execute(f"CREATE TABLE {quote_ident(schema + '_page')}.p{i:04d} (x INT)")
        conn.commit()
        yield schema
    finally:
        for sch in (schema, schema + "_page"):
            with contextlib.suppress(Exception):  # nettoyage au mieux
                cur.execute(f"DROP SCHEMA IF EXISTS {quote_ident(sch)} CASCADE")
        conn.commit()
        conn.close()


@pytest.fixture
def cat(vertica_connection_name):
    manager = ConnectionManager()
    yield Catalog(Executor(manager))
    manager.close_all()


# Requete longue (plusieurs minutes), en lecture seule, qui ne lit aucune table utilisateur.
SLOW_SELECT = (
    "SELECT COUNT(*) AS c FROM (SELECT slice_time FROM ("
    "SELECT '1900-01-01 00:00:00'::TIMESTAMP AS ts UNION ALL "
    "SELECT '2200-01-01 00:00:00'::TIMESTAMP AS ts) a "
    "TIMESERIES slice_time AS '1 second' OVER (ORDER BY ts)) b"
)
BIG_ROWS = 10_000


@pytest.fixture(scope="session")
def preview_schema(vertica_connection_name):
    """Schema temporaire du lot 6 : grosse table, table de valeurs, vue lente."""
    from jupyterlab_vertica_explorer.connection_file import vertica_connection

    schema = f"vexp_prev_{uuid.uuid4().hex[:10]}"
    conn = vertica_connection(vertica_connection_name)
    cur = conn.cursor()
    try:
        cur.execute(f"CREATE SCHEMA {quote_ident(schema)}")
    except Exception as exc:
        conn.close()
        pytest.skip(f"Création de schéma impossible ({type(exc).__name__}) : licence ? (Q-17)")
    s = quote_ident(schema)
    try:
        cur.execute(
            f"CREATE TABLE {s}.big AS SELECT ROW_NUMBER() OVER (ORDER BY slice_time) AS id, "
            "slice_time AS ts FROM (SELECT slice_time FROM ("
            "SELECT '2000-01-01 00:00:00'::TIMESTAMP AS ts UNION ALL "
            f"SELECT '2000-01-01 02:46:39'::TIMESTAMP AS ts) a "
            "TIMESERIES slice_time AS '1 second' OVER (ORDER BY ts)) b"
        )
        cur.execute(
            f"CREATE TABLE {s}.valeurs (id INT, nul VARCHAR(10), chaine VARCHAR(10), "
            "dec NUMERIC(38,6), jour DATE, octets VARBINARY(2000), texte LONG VARCHAR(6000))"
        )
        cur.execute(
            f"INSERT INTO {s}.valeurs VALUES (1, NULL, 'NULL', "
            "123456789012345678901234567890.123456, '2026-11-26', "
            "HEX_TO_BINARY('0x" + "ab" * 1500 + "'), REPEAT('x', 5000))"
        )
        cur.execute(f"CREATE VIEW {s}.lente AS {SLOW_SELECT}")
        conn.commit()
        yield schema
    finally:
        with contextlib.suppress(Exception):
            cur.execute(f"DROP SCHEMA IF EXISTS {s} CASCADE")
            conn.commit()
        conn.close()


@pytest.fixture(scope="session")
def stats_schema(vertica_connection_name):
    """Schema temporaire du lot 7 : valeurs connues, table vide, 200 colonnes, noms difficiles,
    grosse table et vue lente."""
    from jupyterlab_vertica_explorer.connection_file import vertica_connection

    schema = f"vexp_stat_{uuid.uuid4().hex[:10]}"
    conn = vertica_connection(vertica_connection_name)
    cur = conn.cursor()
    try:
        cur.execute(f"CREATE SCHEMA {quote_ident(schema)}")
    except Exception as exc:
        conn.close()
        pytest.skip(f"Création de schéma impossible ({type(exc).__name__}) : licence ? (Q-17)")
    s = quote_ident(schema)
    try:
        cur.execute(
            f"CREATE TABLE {s}.connues (id INT, montant NUMERIC(10,2), nom VARCHAR(20), "
            "jour DATE, ok BOOLEAN, octets VARBINARY(10))"
        )
        cur.execute(
            f"INSERT INTO {s}.connues VALUES (1, 10.00, 'ab', '2026-01-03', true, HEX_TO_BINARY('0x61'))"
        )
        cur.execute(f"INSERT INTO {s}.connues VALUES (2, 20.00, 'abcd', '2026-01-01', false, NULL)")
        cur.execute(
            f"INSERT INTO {s}.connues VALUES (3, NULL, NULL, NULL, NULL, HEX_TO_BINARY('0x62'))"
        )
        cur.execute(
            f"INSERT INTO {s}.connues VALUES (4, 30.00, 'ab', '2026-02-01', true, HEX_TO_BINARY('0x63'))"
        )
        cur.execute(f"CREATE TABLE {s}.vide (a INT, b VARCHAR(5))")
        wide = ", ".join(f"c{i} INT" for i in range(200))
        cur.execute(f"CREATE TABLE {s}.large ({wide})")
        values = ", ".join(str(i) for i in range(200))
        cur.execute(f"INSERT INTO {s}.large VALUES ({values})")
        cur.execute(
            f'CREATE TABLE {s}."Mon Tableau" ("col""x" INT, "select" BOOLEAN, "Espace col" VARCHAR(5))'
        )
        cur.execute(f"INSERT INTO {s}.\"Mon Tableau\" VALUES (1, true, 'a')")
        cur.execute(f"INSERT INTO {s}.\"Mon Tableau\" VALUES (2, NULL, 'b')")
        cur.execute(
            f"CREATE TABLE {s}.gros AS SELECT ROW_NUMBER() OVER (ORDER BY slice_time) AS id, "
            "slice_time AS ts FROM (SELECT slice_time FROM ("
            "SELECT '2000-01-01 00:00:00'::TIMESTAMP AS ts UNION ALL "
            "SELECT '2000-01-02 00:00:00'::TIMESTAMP AS ts) a "
            "TIMESERIES slice_time AS '1 second' OVER (ORDER BY ts)) b"
        )
        cur.execute(f"CREATE VIEW {s}.lente AS {SLOW_SELECT}")
        conn.commit()
        yield schema
    finally:
        with contextlib.suppress(Exception):
            cur.execute(f"DROP SCHEMA IF EXISTS {s} CASCADE")
            conn.commit()
        conn.close()
