"""Editeur SQL (lot 8) : requete saisie par l'utilisateur et statistiques de son resultat.

Exceptions documentees a RT-01 et RT-02 (D-45) :
- les lectures passent par la session en lecture seule habituelle ;
- les modifications exigent ``confirmWrite`` et utilisent une session d'ecriture distincte ;
- le SQL de l'utilisateur n'est modifie que pour l'encadrer comme table derivee (statistiques).
"""

from __future__ import annotations

import re
import time
from typing import Any

from .errors import ExplorerError
from .execution import Executor
from .limits import Limits
from .preview import validate_execution_id, validate_timeout
from .serialize import serialize_rows
from .sqlgen import quote_ident
from .sqlscan import Prepared, prepare
from .stats import StatsService

_STATS_WORDS = {"select", "with"}
# Message d'erreur de Vertica : « Severity: ERROR, Message: <texte>, Sqlstate: ... ».
_SERVER_MESSAGE = re.compile(r"Message: (.*?)(?:, Sqlstate:|, Hint:|$)", re.S)


def _query_failed(exc: ExplorerError) -> ExplorerError:
    """Erreur de la base : le message de Vertica (filtre des secrets) est utile a l'auteur."""
    if exc.code == "INTERNAL" and exc.detail:
        found = _SERVER_MESSAGE.search(exc.detail)
        text = found.group(1) if found else exc.detail.split(": ", 1)[-1]
        return ExplorerError("QUERY_FAILED", text.strip() or exc.message, exc.detail)
    return exc


class SqlService:
    def __init__(self, executor: Executor, stats: StatsService, limits: Limits | None = None):
        self._executor = executor
        self._stats = stats
        self.limits = limits or Limits()

    def _rows(self, rows: object) -> int:
        if rows is None:
            return self.limits.sql_default_rows
        if isinstance(rows, bool) or not isinstance(rows, int) or rows < 1:
            raise ExplorerError(
                "INVALID_REQUEST", "rows doit être un entier supérieur ou égal à 1.", ""
            )
        if rows > self.limits.sql_max_rows:
            raise ExplorerError(
                "LIMIT_EXCEEDED",
                f"Résultat limité à {self.limits.sql_max_rows} lignes (demandé : {rows}).",
                "",
            )
        return rows

    async def run(
        self,
        connection: str,
        sql: object,
        *,
        rows: object = None,
        timeout_seconds: object = None,
        execution_id: object = None,
        confirm_write: object = False,
    ) -> dict[str, Any]:
        prepared = prepare(sql)  # avant toute requete (CA-L8-01)
        n = self._rows(rows)
        timeout = validate_timeout(timeout_seconds, self.limits)
        exec_id = validate_execution_id(execution_id)
        write = prepared.kind == "write"
        if write:
            if not self.limits.sql_allow_write:
                raise ExplorerError(
                    "INVALID_REQUEST",
                    "Les requêtes de modification sont désactivées (VEXP_SQL_ALLOW_WRITE=0).",
                    "",
                )
            if confirm_write is not True:
                raise ExplorerError(
                    "CONFIRMATION_REQUIRED",
                    "Cette requête modifie la base : confirmation requise.",
                    "",
                )
        start = time.monotonic()
        try:
            result = await self._executor.execute(
                connection,
                prepared.sql,
                max_rows=n,
                timeout=timeout,
                execution_id=exec_id,
                write=write,
            )
        except ExplorerError as exc:
            raise _query_failed(exc) from exc
        elapsed_ms = round((time.monotonic() - start) * 1000)
        data, truncated_cells = serialize_rows(result.rows)
        types = list(result.types) + [""] * (len(result.columns) - len(result.types))
        return {
            "executionId": exec_id,
            "kind": prepared.kind,
            "columns": [{"name": c, "type": types[i]} for i, c in enumerate(result.columns)],
            "rows": data,
            "rowCount": len(data),
            "limit": n,
            "truncated": result.truncated,
            "truncatedCells": truncated_cells,
            "elapsedMs": elapsed_ms,
            "message": _message(prepared, result.columns, data) if write else None,
        }

    async def stats(
        self,
        connection: str,
        sql: object,
        *,
        mode: object = "sample",
        sample_rows: object = None,
        confirm: object = False,
        timeout_seconds: object = None,
        execution_id: object = None,
    ) -> dict[str, Any]:
        prepared = prepare(sql)
        if prepared.first_word not in _STATS_WORDS:
            raise ExplorerError(
                "INVALID_REQUEST",
                "Les statistiques ne portent que sur une requête SELECT ou WITH.",
                "",
            )
        # Valide mode, taille et confirmation avant toute requete (CA-L8-08).
        self._stats._validate(mode, sample_rows, confirm)
        source = f"(\n{prepared.sql}\n) AS q"
        exec_id = validate_execution_id(execution_id)
        timeout = (
            float(self.limits.stats_default_timeout_seconds)
            if timeout_seconds is None
            else validate_timeout(timeout_seconds, self.limits)
        )
        with self._executor.group(exec_id):
            try:
                described = await self._executor.execute(
                    connection,
                    f"SELECT * FROM {source} LIMIT 0",
                    max_rows=1,
                    timeout=timeout,
                    execution_id=exec_id,
                )
            except ExplorerError as exc:
                raise _query_failed(exc) from exc
            names = described.columns
            unique = _unique_names(names)
            if unique != names:
                # Colonnes homonymes (jointure) : la table derivee recoit une liste de noms
                # de colonnes distincts (EXG-L8-18), les statistiques les designent ainsi.
                aliases = ", ".join(quote_ident(n) for n in unique)
                source = f"{source} ({aliases})"
                names = unique
            types = list(described.types) + [""] * (len(names) - len(described.types))
            selected = [{"name": name, "type": types[i]} for i, name in enumerate(names)]
            try:
                return await self._stats.compute_source(
                    connection,
                    source,
                    selected,
                    mode=mode,
                    sample_rows=sample_rows,
                    confirm=confirm,
                    timeout_seconds=timeout_seconds,
                    execution_id=exec_id,
                )
            except ExplorerError as exc:
                raise _query_failed(exc) from exc


def _unique_names(names: list[str]) -> list[str]:
    """Rend les noms distincts (casse ignoree, comme Vertica) : ``id``, ``id_2``, ``id_3``..."""
    taken = {n.lower() for n in names}
    seen: set[str] = set()
    result: list[str] = []
    for name in names:
        candidate, k = name, 1
        while candidate.lower() in seen:
            k += 1
            candidate = f"{name}_{k}"
            while candidate.lower() in taken and candidate.lower() not in seen:
                k += 1
                candidate = f"{name}_{k}"
        seen.add(candidate.lower())
        result.append(candidate)
    return result


def _message(prepared: Prepared, columns: list[str], rows: list[list[Any]]) -> str:
    """« n ligne(s) affectée(s) » pour un DML (colonne OUTPUT), sinon « Instruction exécutée. »."""
    if [c.lower() for c in columns] == ["output"] and len(rows) == 1:
        value = rows[0][0]
        if isinstance(value, int | str) and str(value).lstrip("-").isdigit():
            return f"{value} ligne(s) affectée(s)."
    return "Instruction exécutée."
