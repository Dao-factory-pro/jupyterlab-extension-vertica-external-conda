"""Deux voies par connexion (D-73) : le catalogue n'attend pas l'utilisateur, ni l'inverse."""

from __future__ import annotations

import pytest

from jupyterlab_vertica_explorer.connections import ConnectionManager, catalog_key
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor

from .fakes import FakeConnection, FakeConnector


def make():
    connector = FakeConnector(["c"])
    manager = ConnectionManager(connector, connector.lister)
    return connector, manager, Executor(manager)


async def test_une_requete_utilisateur_n_attend_pas_le_chargement_du_catalogue():
    _, manager, executor = make()
    async with manager.catalog_lock("c"):  # un chargement du catalogue est en cours
        result = await executor.execute("c", "SELECT 1", max_rows=10, timeout=2)
    assert result.rows


async def test_une_lecture_du_catalogue_n_attend_pas_une_requete_utilisateur():
    _, manager, executor = make()
    async with manager.query_lock("c"):  # une requête de l'utilisateur est en cours
        result = await executor.execute("c", "SELECT 1", max_rows=10, timeout=2, channel="catalog")
    assert result.rows


async def test_deux_requetes_du_catalogue_se_suivent():
    _, manager, executor = make()
    async with manager.catalog_lock("c"):
        with pytest.raises(ExplorerError) as exc:
            await executor.execute("c", "SELECT 1", max_rows=10, timeout=0.2, channel="catalog")
    assert exc.value.code == "TIMEOUT"


async def test_la_voie_du_catalogue_a_sa_propre_session_en_lecture_seule():
    connector, manager, executor = make()
    await executor.execute("c", "SELECT 1", max_rows=10, timeout=2)
    await executor.execute("c", "SELECT 2", max_rows=10, timeout=2, channel="catalog")
    assert len(connector.opened) == 2  # deux sessions distinctes
    for conn in connector.opened:
        assert any(sql.startswith("SET SESSION") for sql in conn.executed)
    assert manager.open_session_names() == ["c"]  # la session du catalogue n'est pas comptée


async def test_repli_sur_la_voie_utilisateur_si_la_session_du_catalogue_ne_s_ouvre_pas():
    connector, manager, executor = make()
    appels = []

    def refuse(name):
        appels.append(name)
        raise ExplorerError("AUTH_FAILED", "refusé", "")

    manager.get_catalog_session = refuse  # type: ignore[method-assign]
    result = await executor.execute("c", "SELECT 1", max_rows=10, timeout=2, channel="catalog")
    assert result.rows
    assert manager.catalog_channel_available("c") is False
    await executor.execute("c", "SELECT 2", max_rows=10, timeout=2, channel="catalog")
    assert appels == ["c"]  # une seule tentative : ensuite la voie utilisateur directement
    assert len(connector.opened) == 1


async def test_fermer_la_connexion_ferme_la_session_du_catalogue_et_reessaie_la_voie():
    connector, manager, executor = make()
    await executor.execute("c", "SELECT 1", max_rows=10, timeout=2, channel="catalog")
    manager.mark_catalog_unavailable("c")
    assert manager.close("c") is True
    assert manager.catalog_channel_available("c") is True
    assert all(conn.closed for conn in connector.opened)


def test_une_session_adoptee_pour_le_catalogue_rend_la_voie_disponible():
    _, manager, _ = make()
    manager.mark_catalog_unavailable("c")
    conn = FakeConnection()
    manager.adopt_session("c", conn, catalog=True)
    assert manager.catalog_channel_available("c") is True
    assert any(sql.startswith("SET SESSION") for sql in conn.executed)  # lecture seule
    assert catalog_key("c") in manager._sessions
    assert manager.open_session_names() == []  # ce n'est pas une session utilisateur
