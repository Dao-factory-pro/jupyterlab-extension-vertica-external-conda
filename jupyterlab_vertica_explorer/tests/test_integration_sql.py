"""Tests d'integration du lot 8 sur un Vertica reel (CA-L8-07 et CA-L8-09).

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
Les ecritures n'ont lieu que dans le schema temporaire de la fixture (supprime en fin de session).
"""

from __future__ import annotations

import pytest

from jupyterlab_vertica_explorer.catalog import Catalog
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.errors import ExplorerError
from jupyterlab_vertica_explorer.execution import Executor
from jupyterlab_vertica_explorer.limits import Limits
from jupyterlab_vertica_explorer.sqlrun import SqlService
from jupyterlab_vertica_explorer.stats import StatsService

pytestmark = pytest.mark.integration


@pytest.fixture
def service(vertica_connection_name):
    manager = ConnectionManager()
    executor = Executor(manager)
    limits = Limits()
    yield SqlService(executor, StatsService(Catalog(executor), executor, limits), limits)
    manager.close_all()


async def test_CA_L8_07_lecture_ecriture_confirmee_et_erreur_recuperable(
    vertica_connection_name, service, fixture_schema
):
    """CA-L8-07 : lecture, INSERT sans puis avec confirmation, erreur sans casser la session."""
    c = vertica_connection_name
    table = f'"{fixture_schema}"."vexp_sql_ecriture"'
    lecture = await service.run(c, "SELECT 1 AS un, 'a' AS lettre")
    assert lecture["kind"] == "read" and lecture["rows"] == [[1, "a"]]
    assert [col["name"] for col in lecture["columns"]] == ["un", "lettre"]

    await service.run(c, f"CREATE TABLE {table} (id int)", confirm_write=True)
    with pytest.raises(ExplorerError) as exc:
        await service.run(c, f"INSERT INTO {table} VALUES (1)")
    assert exc.value.code == "CONFIRMATION_REQUIRED"
    compte = await service.run(c, f"SELECT COUNT(*) FROM {table}")
    assert compte["rows"] == [[0]]  # rien n'a ete execute sans confirmation

    ecrit = await service.run(c, f"INSERT INTO {table} VALUES (1), (2)", confirm_write=True)
    assert ecrit["kind"] == "write" and "2" in (ecrit["message"] or "")
    compte = await service.run(c, f"SELECT COUNT(*) FROM {table}")
    assert compte["rows"] == [
        [2]
    ]  # visible depuis la session de lecture : la transaction est validee

    with pytest.raises(ExplorerError) as exc:
        await service.run(c, 'DROP TABLE "vexp_inexistante_xyz"."t"', confirm_write=True)
    assert exc.value.code == "QUERY_FAILED"
    suite = await service.run(
        c, f"DELETE FROM {table}", confirm_write=True
    )  # session toujours utilisable
    assert suite["kind"] == "write"
    await service.run(c, f"DROP TABLE {table}", confirm_write=True)


async def test_CA_L8_09_statistiques_d_une_jointure_avec_alias_et_tri(
    vertica_connection_name, service, fixture_schema
):
    """CA-L8-09 : types du resultat, valeurs exactes, ORDER BY et alias dans la requete."""
    c = vertica_connection_name
    sql = (
        "SELECT a.n AS valeur, b.t AS texte "
        "FROM (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4) a "
        "JOIN (SELECT 1 AS n, 'x'::varchar(5) AS t UNION ALL SELECT 2, 'yy' "
        "UNION ALL SELECT 3, NULL UNION ALL SELECT 4, 'x') b ON a.n = b.n ORDER BY a.n DESC"
    )
    res = await service.stats(c, sql, sample_rows=100)
    by = {col["name"]: col for col in res["columns"]}
    assert res["sampleRows"] == 4 and res["exact"] is True
    assert by["valeur"]["family"] == "numeric" and by["valeur"]["distinct"] == 4
    assert by["valeur"]["min"] == "1" and by["valeur"]["max"] == "4"
    assert by["texte"]["family"] == "text" and by["texte"]["nulls"] == 1
    assert by["texte"]["distinct"] == 2
