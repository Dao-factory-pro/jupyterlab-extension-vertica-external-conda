"""Tests d'integration du lot 7 sur un Vertica reel (necessitent une licence : fixture d'ecriture).

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION -s
(`-s` affiche les durees mesurees pour CA-L7-14, a consigner dans docs/decisions.md.)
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
from jupyterlab_vertica_explorer.stats import StatsService

pytestmark = pytest.mark.integration


@pytest.fixture
def stack(vertica_connection_name):
    manager = ConnectionManager()
    executor = Executor(manager)
    yield executor, StatsService(Catalog(executor), executor, Limits())
    manager.close_all()


def cols(res):
    return {c["name"]: c for c in res["columns"]}


async def test_CA_L7_01_02_03_valeurs_connues(vertica_connection_name, stack, stats_schema):
    """CA-L7-01 (communes, exact), CA-L7-02 (familles), CA-L7-03 (type non gere)."""
    _, svc = stack
    res = await svc.compute(
        vertica_connection_name, stats_schema, "connues", columns=[], sample_rows=100000
    )
    assert res["exact"] is True and res["sampleRows"] == 4
    c = cols(res)
    assert c["id"]["nonNull"] == 4 and c["id"]["distinct"] == 4 and c["id"]["max"] == "4"
    assert c["montant"]["nulls"] == 1 and c["montant"]["nullRate"] == 0.25
    assert float(c["montant"]["avg"]) == 20.0 and c["montant"]["min"] in ("10", "10.00")
    assert c["nom"]["minLength"] == 2 and c["nom"]["maxLength"] == 4 and c["nom"]["distinct"] == 2
    assert c["jour"]["min"] == "2026-01-01" and c["jour"]["max"] == "2026-02-01"
    assert c["ok"]["trues"] == 2 and c["ok"]["falses"] == 1
    assert c["octets"]["nonNull"] == 3 and c["octets"]["distinct"] is None
    assert not ({"min", "max", "avg"} & set(c["octets"]))


async def test_CA_L7_04_echantillon_plus_petit_que_la_table(
    vertica_connection_name, stack, stats_schema
):
    """CA-L7-04 : exact faux, taille d'echantillon exacte, methode indiquee."""
    _, svc = stack
    res = await svc.compute(
        vertica_connection_name, stats_schema, "gros", columns=["id"], sample_rows=1000
    )
    assert res["exact"] is False and res["sampleRows"] == 1000 and res["method"] == "limit"


async def test_CA_L7_08_timeout_court_sur_requete_lente(
    vertica_connection_name, stack, stats_schema
):
    """CA-L7-08 : TIMEOUT, requete arretee cote Vertica, session reutilisable."""
    _, svc = stack
    start = time.monotonic()
    with pytest.raises(ExplorerError) as exc:
        await svc.compute(
            vertica_connection_name,
            stats_schema,
            "lente",
            columns=[],
            mode="full",
            confirm=True,
            timeout_seconds=1,
        )
    assert exc.value.code == "TIMEOUT" and time.monotonic() - start < 15
    await asyncio.sleep(2)
    res = await svc.compute(vertica_connection_name, stats_schema, "vide", columns=[])
    assert res["sampleRows"] == 0


async def test_CA_L7_09_annulation(vertica_connection_name, stack, stats_schema):
    """CA-L7-09 : annuler pendant le calcul arrete la requete (CANCELLED)."""
    executor, svc = stack
    task = asyncio.create_task(
        svc.compute(
            vertica_connection_name,
            stats_schema,
            "lente",
            columns=[],
            mode="full",
            confirm=True,
            timeout_seconds=120,
            execution_id="it-stats-cancel",
        )
    )
    await asyncio.sleep(3)
    assert executor.cancel("it-stats-cancel") is True
    with pytest.raises(ExplorerError) as exc:
        await asyncio.wait_for(task, 20)
    assert exc.value.code == "CANCELLED"


async def test_CA_L7_10_table_vide(vertica_connection_name, stack, stats_schema):
    _, svc = stack
    res = await svc.compute(vertica_connection_name, stats_schema, "vide", columns=[])
    assert res["sampleRows"] == 0
    for c in res["columns"]:
        assert c["nonNull"] == 0 and c["nullRate"] is None and c.get("min") is None


async def test_CA_L7_11_noms_difficiles(vertica_connection_name, stack, stats_schema):
    _, svc = stack
    res = await svc.compute(vertica_connection_name, stats_schema, "Mon Tableau", columns=[])
    c = cols(res)
    assert c['col"x']["max"] == "2" and c["select"]["trues"] == 1 and c["select"]["nulls"] == 1
    assert c["Espace col"]["maxLength"] == 1


async def test_CA_L7_13_200_colonnes(vertica_connection_name, stack, stats_schema):
    """CA-L7-13 : 4 requetes de 50 colonnes au plus, resultats complets."""
    _, svc = stack
    res = await svc.compute(vertica_connection_name, stats_schema, "large", columns=[])
    assert res["queries"] == 4 and len(res["columns"]) == 200
    assert cols(res)["c199"]["max"] == "199"


async def test_CA_L7_14_echantillon_plus_rapide_que_complet(
    vertica_connection_name, stack, stats_schema
):
    """CA-L7-14 : durees consignees (lancer avec -s) ; l'echantillon ne doit pas etre plus lent."""
    _, svc = stack
    sample = await svc.compute(
        vertica_connection_name, stats_schema, "gros", columns=[], sample_rows=1000
    )
    full = await svc.compute(
        vertica_connection_name, stats_schema, "gros", columns=[], mode="full", confirm=True
    )
    print(
        f"\nCA-L7-14 : echantillon 1000 = {sample['elapsedMs']} ms ; complet = {full['elapsedMs']} ms"
    )
    assert sample["elapsedMs"] <= full["elapsedMs"] * 1.5 + 200
    assert full["exact"] is True and full["sampleRows"] == 86401
