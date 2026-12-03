"""Tests unitaires du lot 1 : connexions, execution bornee, annulation."""

from __future__ import annotations

import asyncio
import logging
import threading
import time

import pytest

from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor, assert_read_only
from jupyterlab_vertica_explorer.secrets_filter import sanitize

from .fakes import FakeConnector


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def make(names=("b", "a"), clock=None, **kw):
    connector = FakeConnector(list(names), **kw)
    manager = ConnectionManager(connector, connector.lister, clock or Clock())
    return connector, manager, Executor(manager)


def test_CA_L1_01_liste_triee_sans_autre_information():
    """CA-L1-01 : exactement les noms, tries."""
    _, manager, _ = make(("zeta", "alpha"))
    assert manager.list_connections() == ["alpha", "zeta"]


def test_CA_L1_04_connexion_inconnue():
    """CA-L1-04 : nom inconnu -> CONNECTION_NOT_FOUND (404)."""
    _, manager, _ = make()
    with pytest.raises(ExplorerError) as exc:
        manager.get_session("nope")
    assert exc.value.code == "CONNECTION_NOT_FOUND"
    assert exc.value.status == 404


def test_CA_L1_05_authentification_refusee_et_hote_injoignable():
    """CA-L1-05 : AUTH_FAILED / CONNECTION_FAILED."""
    connector, manager, _ = make()
    connector.error = RuntimeError("Authentication failed for user x")
    with pytest.raises(ExplorerError) as exc:
        manager.get_session("a")
    assert exc.value.code == "AUTH_FAILED"
    assert "ticket" in exc.value.message.lower() or "jeton" in exc.value.message.lower()
    connector.error = ConnectionRefusedError("Connection refused to host:5433")
    with pytest.raises(ExplorerError) as exc:
        manager.get_session("a")
    assert exc.value.code == "CONNECTION_FAILED"


def test_EXG_L1_05_session_ouverte_en_lecture_seule():
    """La premiere instruction de chaque session est la mise en lecture seule."""
    connector, manager, _ = make()
    manager.get_session("a")
    assert connector.opened[0].executed[0].startswith("SET SESSION CHARACTERISTICS")
    assert "READ ONLY" in connector.opened[0].executed[0]


def test_CA_L1_07_echec_lecture_seule_refuse_la_session():
    """CA-L1-07 : si l'instruction echoue, pas de repli silencieux."""
    connector, manager, _ = make(fail_read_only=True)
    with pytest.raises(ExplorerError) as exc:
        manager.get_session("a")
    assert exc.value.code == "CONNECTION_FAILED"
    assert connector.opened[0].closed
    assert manager.open_session_names() == []


def test_CA_L1_08_close_puis_reouverture_et_inactivite():
    """CA-L1-08 : close -> reouverture ; 15 min d'inactivite -> fermeture."""
    clock = Clock()
    connector, manager, _ = make(clock=clock)
    first = manager.get_session("a")
    assert manager.get_session("a") is first  # reutilisation
    assert manager.close("a") is True
    assert connector.opened[0].closed
    second = manager.get_session("a")
    assert second is not first and len(connector.opened) == 2
    clock.now += 14 * 60
    assert manager.close_idle() == []
    clock.now += 2 * 60
    assert manager.close_idle() == ["a"]
    assert connector.opened[1].closed
    assert manager.get_session("a") is not second


async def test_EXG_L1_03_execute_renvoie_colonnes_et_lignes():
    _, _, ex = make()
    res = await ex.execute("a", "SELECT n FROM t", max_rows=10, timeout=5)
    assert res.columns == ["n"] and res.rows == [(0,), (1,), (2,)] and not res.truncated


async def test_CA_L1_10_limite_de_lignes():
    """CA-L1-10 : troncature signalee, ou LIMIT_EXCEEDED sur demande."""
    _, _, ex = make(row_count=50)
    res = await ex.execute("a", "SELECT n FROM t", max_rows=10, timeout=5)
    assert len(res.rows) == 10 and res.truncated
    with pytest.raises(ExplorerError) as exc:
        await ex.execute("a", "SELECT n FROM t", max_rows=10, timeout=5, on_overflow="error")
    assert exc.value.code == "LIMIT_EXCEEDED"


async def test_CA_L1_09_timeout_et_session_reutilisable():
    """CA-L1-09 (simule) : TIMEOUT dans le delai + marge, puis la connexion repart."""
    block = threading.Event()
    connector, _, ex = make(block=block)
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await ex.execute("a", "SELECT pg_sleep(100)", max_rows=10, timeout=0.3)
    assert exc.value.code == "TIMEOUT"
    assert time.monotonic() - start < 2
    # Nouvelle requete : une nouvelle session est ouverte et fonctionne.
    connector.conn_kwargs["block"] = None
    res = await ex.execute("a", "SELECT n FROM t", max_rows=10, timeout=5)
    assert res.rows
    assert connector.opened[0].closed and not connector.opened[1].closed


async def test_CA_L1_11_annulation_simulee():
    """CA-L1-11 (simule) : l'annulation ferme la session et renvoie CANCELLED."""
    block = threading.Event()
    connector, _, ex = make(block=block)
    task = asyncio.create_task(
        ex.execute("a", "SELECT slow", max_rows=10, timeout=20, execution_id="exec1")
    )
    for _ in range(100):
        if connector.opened and connector.opened[0].started.is_set():
            break
        await asyncio.sleep(0.02)
    assert ex.cancel("exec1") is True
    with pytest.raises(ExplorerError) as exc:
        await task
    assert exc.value.code == "CANCELLED"
    assert connector.opened[0].closed
    assert ex.cancel("exec1") is False  # terminee : inconnue


async def test_CA_L1_12_requetes_simultanees_serialisees():
    """CA-L1-12 / D-10 : une requete a la fois par connexion, les autres attendent."""
    block = threading.Event()
    connector, _, ex = make(block=block)
    t1 = asyncio.create_task(ex.execute("a", "SELECT 1", max_rows=5, timeout=20))
    for _ in range(100):
        if connector.opened and connector.opened[0].started.is_set():
            break
        await asyncio.sleep(0.02)
    # La seconde ne peut pas demarrer tant que la premiere tient le verrou.
    with pytest.raises(ExplorerError) as exc:
        await ex.execute("a", "SELECT 2", max_rows=5, timeout=0.2)
    assert exc.value.code == "TIMEOUT" and "occupée" in exc.value.message
    block.set()
    await asyncio.sleep(0.2)  # laisse le thread finir avant la fin de la boucle
    res = await t1
    assert res.rows


def test_RT_01_seuls_les_select_sont_executes():
    """RT-01 : tout ce qui n'est pas SELECT/WITH, ou multi-instruction, est refuse."""
    assert_read_only("SELECT 1")
    assert_read_only("  with x as (select 1) select * from x")
    for bad in ("DROP TABLE t", "INSERT INTO t VALUES (1)", "SELECT 1; DROP TABLE t", "COPY t"):
        with pytest.raises(ExplorerError):
            assert_read_only(bad)


def test_sanitize_masque_les_secrets():
    # Valeurs manifestement fictives ; l'URL est assemblee pour eviter les scanners de secrets.
    url = "https://" + "u:pw" + "@srv/x"
    brut = f"host=h password=hunter2 token: abc123 url={url} Bearer abcdefghijkl"
    propre = sanitize(brut)
    for secret in ("hunter2", "abc123", ":pw@", "abcdefghijkl"):
        assert secret not in propre


def test_CA_L1_13_aucun_secret_dans_les_journaux_ni_les_erreurs(caplog):
    """CA-L1-13 : un echec d'authentification ne fuite ni mot de passe ni jeton."""
    connector, manager, _ = make()
    connector.error = RuntimeError("Authentication failed: password=Sup3rS3cret token=tok-XYZ-123")
    with (
        caplog.at_level(logging.DEBUG, logger="jupyterlab_vertica_explorer"),
        pytest.raises(ExplorerError) as exc,
    ):
        manager.get_session("a")
    texte = caplog.text + exc.value.to_json()
    assert "Sup3rS3cret" not in texte and "tok-XYZ-123" not in texte
    assert exc.value.code == "AUTH_FAILED"


async def test_CA_L1_11_annulation_meme_si_le_thread_reste_bloque():
    """CA-L1-11 : l'annulation rend la main meme si close() ne libere pas la requete."""
    block = threading.Event()
    connector, _, ex = make(block=block, stuck=True)
    task = asyncio.create_task(
        ex.execute("a", "SELECT slow", max_rows=10, timeout=30, execution_id="stuck1")
    )
    for _ in range(100):
        if connector.opened and connector.opened[0].started.is_set():
            break
        await asyncio.sleep(0.02)
    start = time.monotonic()
    assert ex.cancel("stuck1") is True
    with pytest.raises(ExplorerError) as exc:
        await asyncio.wait_for(task, 3)
    assert exc.value.code == "CANCELLED"
    assert time.monotonic() - start < 2
    # L'annulation est demandee a Vertica (Connection.cancel) avant la fermeture (Q-14).
    for _ in range(100):
        if connector.opened[0].cancel_calls:
            break
        await asyncio.sleep(0.02)
    assert connector.opened[0].cancel_calls == 1
    block.set()  # libere le thread pour ne pas le laisser dormir
    await asyncio.sleep(0.2)  # laisse le thread finir avant la fin de la boucle


async def test_CA_L1_09_timeout_meme_si_le_thread_reste_bloque():
    """CA-L1-09 : le timeout rend la main meme si la requete ne s'arrete pas."""
    block = threading.Event()
    _, _, ex = make(block=block, stuck=True)
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await ex.execute("a", "SELECT slow", max_rows=10, timeout=0.3)
    assert exc.value.code == "TIMEOUT"
    assert time.monotonic() - start < 2
    block.set()
    await asyncio.sleep(0.2)  # laisse le thread finir avant la fin de la boucle
