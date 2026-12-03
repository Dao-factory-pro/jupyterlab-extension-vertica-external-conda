"""Test d'integration du lot 5 sur un Vertica reel.

Lancer : pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
"""

from __future__ import annotations

import pytest

from jupyterlab_vertica_explorer.catalog import Catalog
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.execution import Executor

pytestmark = pytest.mark.integration


async def test_CA_L5_12_le_sql_genere_s_execute_sans_erreur(
    vertica_connection_name, fixture_schema
):
    """CA-L5-12 : pour chaque objet de la fixture, le SELECT genere s'execute (LIMIT 1)."""
    manager = ConnectionManager()
    try:
        executor = Executor(manager)
        catalogue = Catalog(executor)
        objets = (await catalogue.objects(vertica_connection_name, fixture_schema))["items"]
        assert objets, "la fixture doit contenir des objets"
        for objet in objets:
            sql = (
                await catalogue.select_sql(
                    vertica_connection_name, fixture_schema, objet["name"], [], 1
                )
            )["sql"]
            await executor.execute(vertica_connection_name, sql, max_rows=5, timeout=60)
    finally:
        manager.close_all()
