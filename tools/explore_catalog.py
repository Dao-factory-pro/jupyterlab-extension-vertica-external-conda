#!/usr/bin/env python3
"""Spike Q-12 : affiche les colonnes reelles des vues du catalogue Vertica utilisees.

Usage : python tools/explore_catalog.py NOM_DE_LA_CONNEXION > sortie.md
Lecture seule (SELECT sur v_catalog uniquement). Colle la sortie dans
docs/exploration-catalogue.md (section « Résultats observés »).
"""

from __future__ import annotations

import asyncio
import sys

from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.execution import Executor

VIEWS = ("schemata", "tables", "views", "columns", "view_columns", "comments")
SQL_VERSION = "SELECT version()"
SQL_DESCRIBE = (
    "SELECT table_name, ordinal_position, column_name, data_type "
    "FROM v_catalog.system_columns WHERE table_schema = 'v_catalog' "
    "AND table_name IN ('schemata', 'tables', 'views', 'columns', 'view_columns', 'comments') "
    "ORDER BY table_name, ordinal_position"
)
SQL_SAMPLES = {
    "schemata": "SELECT * FROM v_catalog.schemata LIMIT 3",
    "tables": "SELECT * FROM v_catalog.tables LIMIT 3",
    "views": "SELECT * FROM v_catalog.views LIMIT 3",
    "columns": "SELECT * FROM v_catalog.columns LIMIT 3",
    "view_columns": "SELECT * FROM v_catalog.view_columns LIMIT 3",
}


async def run(connection: str) -> str:
    manager = ConnectionManager()
    ex = Executor(manager)
    out: list[str] = []
    try:
        version = await ex.execute(connection, SQL_VERSION, max_rows=1, timeout=30)
        out.append(f"Version : {version.rows[0][0]}\n")
        desc = await ex.execute(connection, SQL_DESCRIBE, max_rows=2000, timeout=60)
        out.append("## Colonnes des vues du catalogue\n")
        out.append("| vue | position | colonne | type |\n|---|---|---|---|")
        out.extend(f"| {r[0]} | {r[1]} | {r[2]} | {r[3]} |" for r in desc.rows)
        for name, sql in SQL_SAMPLES.items():
            res = await ex.execute(connection, sql, max_rows=3, timeout=60)
            out.append(f"\n## Exemple `v_catalog.{name}`\n")
            out.append("colonnes : " + ", ".join(res.columns))
            out.extend(f"- {row}" for row in res.rows)
    finally:
        manager.close_all()
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    print(asyncio.run(run(args[0])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
