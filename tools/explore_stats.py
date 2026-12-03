#!/usr/bin/env python3
"""Spike Q-15 / Q-16 : echantillonnage et estimation de taille sur le Vertica reel.

Usage : python tools/explore_stats.py CONNEXION SCHEMA TABLE [N]
Lecture seule. Affiche (a coller dans docs/decisions.md) :
- si des syntaxes d'echantillonnage de type TABLESAMPLE existent ;
- le cout compare d'un parcours `LIMIT N` (methode retenue) et d'un parcours complet ;
- le resultat de la requete d'estimation de taille (v_monitor.projection_storage).
"""

from __future__ import annotations

import asyncio
import sys
import time

from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.execution import Executor
from jupyterlab_vertica_explorer.sqlgen import quote_ident
from jupyterlab_vertica_explorer.stats import StatsService

CANDIDATES = [
    "SELECT COUNT(*) FROM {t} TABLESAMPLE(1)",
    "SELECT COUNT(*) FROM {t} TABLESAMPLE (1 PERCENT)",
    "SELECT COUNT(*) FROM {t} TABLESAMPLE BERNOULLI (1)",
]


async def timed(ex: Executor, connection: str, sql: str) -> tuple[object, float]:
    start = time.monotonic()
    res = await ex.execute(connection, sql, max_rows=1, timeout=300)
    return res.rows[0][0], (time.monotonic() - start) * 1000


async def run(connection: str, schema: str, table: str, n: int) -> None:
    manager = ConnectionManager()
    ex = Executor(manager)
    t = f"{quote_ident(schema)}.{quote_ident(table)}"
    try:
        print(f"## Spike statistiques — {schema}.{table}\n")
        print("### Syntaxes d'échantillonnage (Q-15)")
        for sql in CANDIDATES:
            try:
                value, ms = await timed(ex, connection, sql.format(t=t))
                print(f"- OK `{sql.format(t='…')}` → {value} lignes en {ms:.0f} ms")
            except Exception as exc:
                print(f"- refusé `{sql.format(t='…')}` : {type(exc).__name__} {str(exc)[:90]!r}")
        print("\n### Coût LIMIT contre parcours complet (Q-15)")
        sample = f"SELECT COUNT(*) FROM (SELECT * FROM {t} LIMIT {n}) AS s"
        value, ms = await timed(ex, connection, sample)
        print(f"- échantillon LIMIT {n} : {value} lignes en {ms:.0f} ms")
        value, ms = await timed(ex, connection, f"SELECT COUNT(*) FROM {t}")
        print(f"- parcours complet : {value} lignes en {ms:.0f} ms")
        print("\n### Estimation de taille sans parcours (Q-16)")
        res = await ex.execute(
            connection, StatsService.SQL_ESTIMATE, (schema, table), max_rows=1, timeout=30
        )
        print(f"- projection_storage : {res.rows[0][0]!r} (comparer au parcours complet ci-dessus)")
    finally:
        manager.close_all()


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) not in (3, 4):
        print(__doc__, file=sys.stderr)
        return 2
    n = int(args[3]) if len(args) == 4 else 100000
    asyncio.run(run(args[0], args[1], args[2], n))
    return 0


if __name__ == "__main__":
    sys.exit(main())
