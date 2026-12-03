"""Tests d'integration du lot 6 sur un Vertica reel (necessitent une licence : fixture d'ecriture).

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
"""

from __future__ import annotations

import asyncio
import time

import pytest

from jupyterlab_vertica_explorer.catalog import Catalog
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.preview import PreviewService

from .integration_fixtures import BIG_ROWS

pytestmark = pytest.mark.integration

SLOW_FRAGMENT = "%TIMESERIES slice_time AS%1 second%"


@pytest.fixture
def stack(vertica_connection_name):
    manager = ConnectionManager()
    executor = Executor(manager)
    service = PreviewService(Catalog(executor), executor, Limits())
    yield manager, executor, service
    manager.close_all()


async def _active_slow_queries(executor, connection):
    res = await executor.execute(
        connection,
        "SELECT COUNT(*) FROM v_monitor.sessions "
        f"WHERE current_statement ILIKE '{SLOW_FRAGMENT}' "
        "AND current_statement NOT ILIKE '%v_monitor%'",
        max_rows=1,
        timeout=30,
    )
    return res.rows[0][0]


async def test_CA_L6_01_apercu_de_50_lignes(vertica_connection_name, stack, preview_schema):
    """CA-L6-01 : 50 lignes sur une table de 10 000, colonnes et types attendus."""
    _, _, service = stack
    res = await service.preview(vertica_connection_name, preview_schema, "big", 50)
    assert res["rowCount"] == 50 and len(res["rows"]) == 50
    assert [c["name"] for c in res["columns"]] == ["id", "ts"]
    assert res["columns"][1]["type"].lower().startswith("timestamp")
    assert BIG_ROWS > 50


async def test_CA_L6_03_timeout_arrete_la_requete(vertica_connection_name, stack, preview_schema):
    """CA-L6-03 : TIMEOUT a 1 s, requete absente de Vertica ensuite, nouvel apercu possible."""
    _, executor, service = stack
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await service.preview(
            vertica_connection_name, preview_schema, "lente", 10, timeout_seconds=1
        )
    assert exc.value.code == "TIMEOUT"
    assert time.monotonic() - start < 15
    await asyncio.sleep(2)  # laisse a Vertica le temps de traiter l'annulation
    assert await _active_slow_queries(executor, vertica_connection_name) == 0
    res = await service.preview(vertica_connection_name, preview_schema, "big", 5)
    assert res["rowCount"] == 5


async def test_CA_L6_04_annulation_arrete_la_requete(
    vertica_connection_name, stack, preview_schema
):
    """CA-L6-04 : annuler un apercu lent l'arrete cote Vertica (CANCELLED)."""
    _, executor, service = stack
    task = asyncio.create_task(
        service.preview(
            vertica_connection_name,
            preview_schema,
            "lente",
            10,
            timeout_seconds=120,
            execution_id="it-preview-cancel",
        )
    )
    await asyncio.sleep(3)
    assert executor.cancel("it-preview-cancel") is True
    with pytest.raises(ExplorerError) as exc:
        await asyncio.wait_for(task, 20)
    assert exc.value.code == "CANCELLED"
    await asyncio.sleep(2)
    assert await _active_slow_queries(executor, vertica_connection_name) == 0


async def test_CA_L6_06_valeurs_de_la_fixture(vertica_connection_name, stack, preview_schema):
    """CA-L6-06 : NULL, decimal de 30 chiffres, date ISO, binaire hexa tronque, texte tronque."""
    _, _, service = stack
    res = await service.preview(vertica_connection_name, preview_schema, "valeurs", 5)
    row = dict(zip([c["name"] for c in res["columns"]], res["rows"][0], strict=True))
    assert row["nul"] is None and row["chaine"] == "NULL"
    assert row["dec"] == "123456789012345678901234567890.123456"
    assert row["jour"] == "2026-11-26"
    assert len(row["octets"]) == 1000 and all(ch in "0123456789abcdef" for ch in row["octets"])
    assert len(row["texte"]) == 1000
    names = [c["name"] for c in res["columns"]]
    cut = {tuple(p) for p in res["truncatedCells"]}
    assert (0, names.index("octets")) in cut and (0, names.index("texte")) in cut


def test_CA_L6_11_ecriture_refusee_par_la_session(vertica_connection_name, stack):
    """CA-L6-11 : la session de l'apercu refuse toute ecriture (RT-01)."""
    manager, _, _ = stack
    cur = manager.get_session(vertica_connection_name).conn.cursor()
    with pytest.raises(Exception, match=r"(?i)read.?only|not allowed|permission"):
        cur.execute("CREATE LOCAL TEMPORARY TABLE vexp_prev_ro (x INT) ON COMMIT PRESERVE ROWS")
