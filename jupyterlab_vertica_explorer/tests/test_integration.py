"""Tests d'integration du lot 1 sur un Vertica reel.

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
Ces tests sont a executer par l'utilisateur (voir docs/questions-ouvertes.md, Q-10, Q-11, Q-14).
"""

from __future__ import annotations

import asyncio
import time

import pytest

from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor

pytestmark = pytest.mark.integration

# Requete volontairement longue, en lecture seule, sans toucher aucune table : une serie
# temporelle d'une seconde sur trois siecles (observee a plus de deux minutes sur Vertica 26.2).
LONG_SQL = (
    "SELECT COUNT(*) FROM (SELECT slice_time FROM ("
    "SELECT '1900-01-01 00:00:00'::TIMESTAMP AS ts UNION ALL "
    "SELECT '2200-01-01 00:00:00'::TIMESTAMP AS ts) a "
    "TIMESERIES slice_time AS '1 second' OVER (ORDER BY ts)) b"
)


@pytest.fixture
def manager(vertica_connection_name):
    mgr = ConnectionManager()
    yield mgr
    mgr.close_all()


@pytest.fixture
def executor(manager):
    return Executor(manager)


async def test_CA_L1_03_test_connexion_reelle(vertica_connection_name, executor):
    """CA-L1-03 : version, base et utilisateur non vides."""
    res = await executor.execute(
        vertica_connection_name,
        "SELECT version(), current_database(), current_user()",
        max_rows=1,
        timeout=30,
    )
    assert all(str(v) for v in res.rows[0])


def test_CA_L1_06_ecriture_refusee_par_la_session(vertica_connection_name, manager):
    """CA-L1-06 : la session est en lecture seule (Q-10 : valider l'instruction)."""
    session = manager.get_session(vertica_connection_name)
    cur = session.conn.cursor()
    with pytest.raises(Exception, match=r"(?i)read.?only|READ ONLY|not allowed|permission"):
        cur.execute("CREATE LOCAL TEMPORARY TABLE vexp_ro_test (x INT) ON COMMIT PRESERVE ROWS")


async def test_CA_L1_09_timeout_reel(vertica_connection_name, executor):
    """CA-L1-09 : TIMEOUT dans le delai + marge, la connexion reste utilisable."""
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await executor.execute(vertica_connection_name, LONG_SQL, max_rows=1, timeout=2)
    assert exc.value.code == "TIMEOUT"
    assert time.monotonic() - start < 10
    res = await executor.execute(vertica_connection_name, "SELECT 1", max_rows=1, timeout=30)
    assert res.rows == [(1,)]


async def test_CA_L1_11_annulation_reelle(vertica_connection_name, executor):
    """CA-L1-11 : la requete s'arrete (CANCELLED) ; Q-14 : verifier dans v_monitor."""
    task = asyncio.create_task(
        executor.execute(
            vertica_connection_name, LONG_SQL, max_rows=1, timeout=60, execution_id="it-cancel"
        )
    )
    await asyncio.sleep(2)
    assert executor.cancel("it-cancel") is True
    with pytest.raises(ExplorerError) as exc:
        await asyncio.wait_for(task, 15)
    assert exc.value.code == "CANCELLED"
    # Verification cote serveur : plus de requete longue active. La requete de verification est
    # exclue par `NOT ILIKE '%v_monitor%'` : sans cela elle se reconnaitrait elle-meme (son texte
    # contient le motif cherche et elle est en cours, duree NULL) et le compte vaudrait toujours 1.
    active = -1
    for _ in range(20):
        res = await executor.execute(
            vertica_connection_name,
            "SELECT COUNT(*) FROM v_monitor.query_requests "
            "WHERE request LIKE '%TIMESERIES slice_time AS%1 second%' "
            "AND request NOT ILIKE '%v_monitor%' AND request_duration_ms IS NULL",
            max_rows=1,
            timeout=30,
        )
        active = res.rows[0][0]
        if active == 0:
            break
        await asyncio.sleep(0.5)  # laisse Vertica enregistrer la fin de la requete annulee
    assert active == 0
