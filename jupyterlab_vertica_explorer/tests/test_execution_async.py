"""Tests du lot 18 : executions longues en arriere-plan (POST rapide, GET d'etat).

Chaque test cite l'identifiant du critere d'acceptation de ``specs/lot-18-execution-asynchrone.md``.
"""

from __future__ import annotations

import asyncio
import json
import threading

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor
from jupyterlab_vertica_explorer.jobs import JobRegistry
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.sqlrun import SqlService
from jupyterlab_vertica_explorer.stats import StatsService

from .fakes import FakeConnector


def make_state(**conn_kwargs):
    connector = FakeConnector(["c"], **conn_kwargs)
    manager = ConnectionManager(connector=connector, lister=connector.lister)
    executor = Executor(manager)
    limits = Limits()
    state = handlers.ExplorerState(manager=manager)
    state.sql = SqlService(executor, StatsService(None, executor, limits), limits)  # type: ignore[arg-type]
    state.executor = executor
    return state, connector


async def wait_until(predicate, seconds=5.0):
    deadline = asyncio.get_running_loop().time() + seconds
    while not predicate():
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError("delai depasse")
        await asyncio.sleep(0.02)


async def post_run(jp_fetch, body, headers=None):
    r = await jp_fetch(
        "vertica-explorer",
        "api",
        "sql",
        "run",
        method="POST",
        body=json.dumps(body),
        headers=headers,
    )
    return r.code, json.loads(r.body)


async def get_state(jp_fetch, execution_id, headers=None):
    r = await jp_fetch("vertica-explorer", "api", "executions", execution_id, headers=headers)
    return json.loads(r.body)


async def poll_until_finished(jp_fetch, execution_id, headers=None):
    for _ in range(200):
        state = await get_state(jp_fetch, execution_id, headers)
        if state["status"] != "running":
            return state
        await asyncio.sleep(0.02)
    raise AssertionError("l'execution ne se termine pas")


@pytest.fixture
def blocked(jp_web_app):
    """Serveur dont les requetes restent bloquees tant que ``release`` n'est pas leve."""
    release = threading.Event()
    state, connector = make_state(row_count=2, block=release)
    handlers.setup_route_handlers(jp_web_app, state)
    yield state, connector, release
    release.set()


@pytest.fixture
def quick(jp_web_app):
    state, connector = make_state(row_count=2)
    handlers.setup_route_handlers(jp_web_app, state)
    return state, connector


async def test_CA_L18_01_le_post_rend_aussitot_et_le_resultat_se_lit_ensuite(jp_fetch, blocked):
    _, connector, release = blocked
    code, body = await post_run(
        jp_fetch,
        {
            "connection": "c",
            "sql": "SELECT n FROM t",
            "rows": 5,
            "async": True,
            "executionId": "exec-lent-1",
        },
    )
    # La requete SQL n'est pas finie (elle est bloquee) et pourtant le POST est deja revenu.
    assert code == 202
    assert body == {"executionId": "exec-lent-1", "status": "running"}
    await wait_until(lambda: bool(connector.opened) and connector.opened[0].started.is_set())
    assert (await get_state(jp_fetch, "exec-lent-1")) == {"status": "running"}
    release.set()
    final = await poll_until_finished(jp_fetch, "exec-lent-1")
    assert final["status"] == "done"
    assert final["result"]["kind"] == "read" and final["result"]["rowCount"] == 2
    # Interrogeable plusieurs fois (reponse perdue, nouvel essai).
    assert (await get_state(jp_fetch, "exec-lent-1"))["status"] == "done"


async def test_CA_L18_02_le_mode_synchrone_reste_inchange(jp_fetch, quick):
    code, body = await post_run(jp_fetch, {"connection": "c", "sql": "SELECT n FROM t", "rows": 5})
    assert code == 200 and body["kind"] == "read" and body["rowCount"] == 2


async def test_CA_L18_03_les_erreurs_arrivent_par_l_etat_avec_le_meme_code(jp_fetch, quick):
    _, ack = await post_run(
        jp_fetch,
        {"connection": "c", "sql": "DROP TABLE t", "async": True, "executionId": "exec-err-1"},
    )
    assert ack["status"] == "running"
    final = await poll_until_finished(jp_fetch, "exec-err-1")
    assert final["status"] == "error"
    assert final["error"]["code"] == "CONFIRMATION_REQUIRED"
    # Message traduit selon la langue de la requete d'interrogation.
    en = await get_state(jp_fetch, "exec-err-1", headers={"X-Vexp-Language": "en"})
    assert en["error"]["message"] != final["error"]["message"]
    assert "confirm" in en["error"]["message"].lower()


async def test_CA_L18_04_l_annulation_arrive_comme_erreur_cancelled(jp_fetch, blocked):
    _, connector, _ = blocked
    await post_run(
        jp_fetch,
        {"connection": "c", "sql": "SELECT 1", "async": True, "executionId": "exec-annule-1"},
    )
    await wait_until(lambda: bool(connector.opened) and connector.opened[0].started.is_set())
    r = await jp_fetch(
        "vertica-explorer", "api", "executions", "exec-annule-1", "cancel", method="POST", body=""
    )
    assert json.loads(r.body) == {"cancelled": True}
    final = await poll_until_finished(jp_fetch, "exec-annule-1")
    assert final["status"] == "error" and final["error"]["code"] == "CANCELLED"


async def test_CA_L18_05_identifiant_requis_unique_et_inconnu_refuse(jp_fetch, blocked):
    with pytest.raises(HTTPClientError) as exc:
        await post_run(jp_fetch, {"connection": "c", "sql": "SELECT 1", "async": True})
    assert exc.value.code == 400
    with pytest.raises(HTTPClientError) as exc:
        await post_run(
            jp_fetch,
            {"connection": "c", "sql": "SELECT 1", "async": True, "executionId": "bad id!"},
        )
    assert exc.value.code == 400
    await post_run(
        jp_fetch,
        {"connection": "c", "sql": "SELECT 1", "async": True, "executionId": "exec-double-1"},
    )
    with pytest.raises(HTTPClientError) as exc:
        await post_run(
            jp_fetch,
            {"connection": "c", "sql": "SELECT 1", "async": True, "executionId": "exec-double-1"},
        )
    assert exc.value.code == 400
    with pytest.raises(HTTPClientError) as exc:
        await get_state(jp_fetch, "exec-inexistant-1")
    assert exc.value.code == 404


async def test_CA_L18_06_les_quatre_executions_longues_sont_concernees():
    for cls in (
        handlers.PreviewHandler,
        handlers.StatsHandler,
        handlers.SqlRunHandler,
        handlers.SqlStatsHandler,
    ):
        assert issubclass(cls, handlers.LongRunHandler)


async def test_CA_L18_07_resultat_oublie_apres_le_delai_et_nombre_borne():
    now = [0.0]
    registry = JobRegistry(ttl_seconds=10, max_jobs=2, clock=lambda: now[0])

    async def work():
        return {"ok": True}

    registry.start("a", work)
    registry.start("b", work)
    with pytest.raises(ExplorerError) as exc:
        registry.start("c", work)
    assert exc.value.code == "LIMIT_EXCEEDED"
    await asyncio.sleep(0.05)
    assert registry.get("a", None) == {"status": "done", "result": {"ok": True}}
    now[0] = 11.0
    assert registry.get("a", None) is None  # oublie
    registry.start("c", work)  # de la place est revenue
    assert registry.running() <= 1


async def test_CA_L18_08_une_exception_inattendue_devient_une_erreur_interne():
    registry = JobRegistry()

    async def boom():
        raise RuntimeError("mot de passe=secret123")

    registry.start("x", boom)
    await asyncio.sleep(0.05)
    state = registry.get("x", None)
    assert state is not None and state["status"] == "error"
    assert state["error"]["code"] == "INTERNAL"
