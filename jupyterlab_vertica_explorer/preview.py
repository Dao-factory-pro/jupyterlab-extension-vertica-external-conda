"""Apercu des premieres lignes d'une table ou d'une vue (lot 6).

La requete est construite ici (jamais fournie par le navigateur, RT-02), bornee en lignes et en
temps (RT-05), annulable (RT-08) et executee en lecture seule par le moteur du lot 1.
"""

from __future__ import annotations

import re
import time
import uuid
from typing import Any

from .catalog import Catalog
from .errors import ExplorerError
from .execution import Executor
from .limits import Limits
from .serialize import serialize_rows
from .sqlgen import build_preview_sql

_EXECUTION_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def validate_rows(rows: object, limits: Limits) -> int:
    """Valide le nombre de lignes demande ; refuse au-dela du plafond sans rien executer."""
    if isinstance(rows, bool) or not isinstance(rows, int) or rows < 1:
        raise ExplorerError(
            "INVALID_REQUEST", "rows doit être un entier supérieur ou égal à 1.", ""
        )
    if rows > limits.preview_max_rows:
        raise ExplorerError(
            "LIMIT_EXCEEDED",
            f"Aperçu limité à {limits.preview_max_rows} lignes (demandé : {rows}).",
            "",
        )
    return rows


def validate_offset(offset: object) -> int:
    """Valide le decalage d'un paquet suivant (EXG-L6-13) : entier >= 0, defaut 0."""
    if offset is None:
        return 0
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ExplorerError(
            "INVALID_REQUEST", "offset doit être un entier supérieur ou égal à 0.", ""
        )
    return offset


def validate_timeout(value: object, limits: Limits) -> float:
    if value is None:
        return float(limits.default_timeout_seconds)
    if isinstance(value, bool) or not isinstance(value, int | float) or value <= 0:
        raise ExplorerError("INVALID_REQUEST", "timeoutSeconds doit être un nombre > 0.", "")
    if value > limits.max_timeout_seconds:
        raise ExplorerError(
            "LIMIT_EXCEEDED",
            f"Timeout limité à {limits.max_timeout_seconds} s (demandé : {value:g}).",
            "",
        )
    return float(value)


def validate_execution_id(value: object) -> str:
    if value is None:
        return uuid.uuid4().hex
    if not isinstance(value, str) or not _EXECUTION_ID.match(value):
        raise ExplorerError("INVALID_REQUEST", "executionId invalide.", "")
    return value


class PreviewService:
    def __init__(self, catalog: Catalog, executor: Executor, limits: Limits | None = None) -> None:
        self._catalog = catalog
        self._executor = executor
        self.limits = limits or Limits()

    async def preview(
        self,
        connection: str,
        schema: str,
        obj: str,
        rows: object,
        *,
        offset: object = None,
        timeout_seconds: object = None,
        execution_id: object = None,
    ) -> dict[str, Any]:
        n = validate_rows(rows, self.limits)  # avant toute requete (CA-L6-02)
        skip = validate_offset(offset)
        timeout = validate_timeout(timeout_seconds, self.limits)
        exec_id = validate_execution_id(execution_id)

        # Revalide l'objet contre le catalogue et recupere les types affichables (EXG-L6-05).
        known = (await self._catalog.columns(connection, schema, obj))["columns"]
        sql = build_preview_sql(schema, obj, n, skip)

        start = time.monotonic()
        result = await self._executor.execute(
            connection, sql, max_rows=n, timeout=timeout, execution_id=exec_id
        )
        elapsed_ms = round((time.monotonic() - start) * 1000)

        types = [c["type"] for c in known]
        columns = [
            {"name": name, "type": types[i] if i < len(types) else ""}
            for i, name in enumerate(result.columns)
        ]
        data, truncated_cells = serialize_rows(result.rows)
        return {
            "executionId": exec_id,
            "columns": columns,
            "rows": data,
            "rowCount": len(data),
            "limit": n,
            "offset": skip,
            "truncatedCells": truncated_cells,
            "elapsedMs": elapsed_ms,
        }
