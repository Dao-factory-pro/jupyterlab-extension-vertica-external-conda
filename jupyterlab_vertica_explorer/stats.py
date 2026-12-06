"""Statistiques de base d'une table ou d'une vue (lot 7).

- un seul parcours par groupe de 50 colonnes au plus (EXG-L7-01, EXG-L7-10) ;
- mode ``sample`` (premieres lignes, ``LIMIT``) ou ``full`` apres confirmation (EXG-L7-04/05) ;
- un seul timeout global et une annulation qui arrete toutes les requetes (EXG-L7-06, EXG-L7-10) ;
- SQL construit ici : seuls des identifiants quotes et un entier valide y figurent (EXG-L7-08).

Methode d'echantillonnage (Q-15) : ``limit`` = les ``n`` premieres lignes lues (arret anticipe de
Vertica, cout minimal mais biais possible selon l'ordre physique). ``TABLESAMPLE`` n'est pas
utilise : sa disponibilite reste a confirmer sur le Vertica reel (voir docs/decisions.md).
"""

from __future__ import annotations

import math
import re
import time
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Literal

from .catalog import Catalog
from .errors import ExplorerError
from .execution import Executor
from .limits import Limits
from .preview import validate_execution_id, validate_timeout
from .serialize import serialize_value
from .sqlgen import quote_ident

Family = Literal["numeric", "text", "datetime", "boolean", "other"]

MAX_COLUMNS_PER_QUERY = 50
COUNT_TIMEOUT_SECONDS = 120  # SELECT COUNT(*) d'une grosse table (D-93)
METHOD_SAMPLE = "limit"
METHOD_FULL = "full"

_NUMERIC = re.compile(
    r"^(int|integer|bigint|smallint|tinyint|int8|numeric|decimal|number|float|float8|double|real|money)\b",
    re.I,
)
_DATETIME = re.compile(r"^(date|time|timetz|timestamp|timestamptz|smalldatetime|datetime)\b", re.I)
_TEXT = re.compile(r"^(long\s+varchar|varchar|char|character|text)\b", re.I)
_BOOLEAN = re.compile(r"^(boolean|bool)\b", re.I)


def type_family(data_type: str) -> Family:
    """Famille de metriques d'un type Vertica (``data_type`` du catalogue)."""
    t = data_type.strip()
    if _BOOLEAN.match(t):
        return "boolean"
    if _NUMERIC.match(t):
        return "numeric"
    if _TEXT.match(t):
        return "text"
    if _DATETIME.match(t):
        return "datetime"
    return "other"  # binaire, geometrie, uuid, interval, tableaux...


@dataclass(frozen=True)
class _Metric:
    """Une expression du SELECT : (indice de colonne, cle de resultat)."""

    column: int
    key: str


def _expressions(ident: str, family: Family) -> list[tuple[str, str]]:
    """Expressions SQL (texte, cle) d'une colonne selon sa famille ; ``ident`` est deja quote."""
    exprs = [(f"COUNT({ident})", "nonNull")]
    if family != "other":
        exprs.append((f"COUNT(DISTINCT {ident})", "distinct"))
    if family == "numeric":
        exprs += [
            (f"MIN({ident})", "min"),
            (f"MAX({ident})", "max"),
            (f"AVG({ident})", "avg"),
            (f"STDDEV({ident})", "stddev"),
        ]
    elif family == "text":
        exprs += [
            (f"MIN(LENGTH({ident}))", "minLength"),
            (f"MAX(LENGTH({ident}))", "maxLength"),
            (f"MIN({ident})", "min"),
            (f"MAX({ident})", "max"),
        ]
    elif family == "datetime":
        exprs += [(f"MIN({ident})", "min"), (f"MAX({ident})", "max")]
    elif family == "boolean":
        exprs += [
            (f"COUNT(CASE WHEN {ident} THEN 1 END)", "trues"),
            (f"COUNT(CASE WHEN NOT {ident} THEN 1 END)", "falses"),
        ]
    return exprs


def build_stats_sql(
    schema: str,
    obj: str,
    columns: list[tuple[str, Family]],
    sample_rows: int | None,
    *,
    source: str | None = None,
) -> tuple[str, list[_Metric | None]]:
    """SQL d'un groupe de colonnes et sa disposition (``None`` = ``COUNT(*)`` du parcours).

    ``sample_rows`` ``None`` = table complete. Aucune valeur de colonne n'est interpolee :
    uniquement des identifiants quotes et, en mode echantillon, un entier valide.
    ``source`` remplace ``schema.objet`` par une expression FROM deja construite (lot 8 : requete
    de l'utilisateur comme table derivee).
    """
    if not columns:
        raise ExplorerError("INVALID_REQUEST", "Aucune colonne à analyser.", "")
    layout: list[_Metric | None] = [None]
    selects = ["COUNT(*)"]
    for index, (name, family) in enumerate(columns):
        for text, key in _expressions(quote_ident(name), family):
            selects.append(text)
            layout.append(_Metric(index, key))
    source = source or f"{quote_ident(schema)}.{quote_ident(obj)}"
    if sample_rows is not None:
        if isinstance(sample_rows, bool) or not isinstance(sample_rows, int) or sample_rows < 1:
            raise ExplorerError("INVALID_REQUEST", "sampleRows invalide.", "")
        listed = ", ".join(quote_ident(name) for name, _ in columns)
        source = f"(SELECT {listed} FROM {source} LIMIT {sample_rows}) AS sample"
    sql = "SELECT\n    " + ",\n    ".join(selects) + f"\nFROM {source}"
    return sql, layout


def chunks(items: list[Any], size: int = MAX_COLUMNS_PER_QUERY) -> list[list[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def _is_nan(value: Any) -> bool:
    if isinstance(value, float):
        return math.isnan(value)
    if isinstance(value, Decimal):
        return value.is_nan()
    return False


def _as_text(value: Any) -> str | None:
    """Valeur en chaine (RT-12) : min/max/avg/ecart-type sortent toujours en chaine."""
    converted, _ = serialize_value(value)
    return None if converted is None else str(converted)


class StatsService:
    def __init__(self, catalog: Catalog, executor: Executor, limits: Limits | None = None) -> None:
        self._catalog = catalog
        self._executor = executor
        self.limits = limits or Limits()

    # ------------------------------------------------------------------ validation
    def _validate(
        self, mode: object, sample_rows: object, confirm: object
    ) -> tuple[str, int | None]:
        if mode not in ("sample", "full"):
            raise ExplorerError("INVALID_REQUEST", "mode doit valoir « sample » ou « full ».", "")
        if mode == "full":
            if confirm is not True:
                raise ExplorerError(
                    "INVALID_REQUEST",
                    "Le mode complet exige une confirmation explicite (confirm: true).",
                    "",
                )
            return "full", None
        n = self.limits.stats_sample_rows if sample_rows is None else sample_rows
        if isinstance(n, bool) or not isinstance(n, int) or n < 1:
            raise ExplorerError(
                "INVALID_REQUEST", "sampleRows doit être un entier supérieur ou égal à 1.", ""
            )
        if n > self.limits.stats_max_sample_rows:
            raise ExplorerError(
                "LIMIT_EXCEEDED",
                f"Échantillon limité à {self.limits.stats_max_sample_rows} lignes (demandé : {n}).",
                "",
            )
        return "sample", n

    # ------------------------------------------------------------------ taille (D-93)
    async def estimate_rows(self, connection: str, schema: str, obj: str) -> dict[str, Any]:
        """Nombre de lignes de la table par ``SELECT COUNT(*)`` (plus rapide que les projections).

        ``None`` si le comptage echoue (droits, delai). Le nom de la route et du champ
        (``estimatedRows``) est conserve ; la valeur est desormais exacte (D-93).
        """
        await self._catalog.columns(connection, schema, obj)  # revalide l'objet
        sql = f"SELECT COUNT(*) FROM {quote_ident(schema)}.{quote_ident(obj)}"
        try:
            result = await self._executor.execute(
                connection, sql, None, max_rows=1, timeout=COUNT_TIMEOUT_SECONDS
            )
            value = result.rows[0][0] if result.rows else None
            return {"estimatedRows": int(value) if value is not None else None}
        except Exception:  # droits insuffisants, delai depasse, vue illisible...
            return {"estimatedRows": None}

    # ------------------------------------------------------------------ calcul
    async def compute(
        self,
        connection: str,
        schema: str,
        obj: str,
        *,
        columns: list[str],
        mode: object = "sample",
        sample_rows: object = None,
        confirm: object = False,
        timeout_seconds: object = None,
        execution_id: object = None,
    ) -> dict[str, Any]:
        mode_name, n = self._validate(mode, sample_rows, confirm)  # avant toute requete
        if timeout_seconds is None:
            timeout = float(self.limits.stats_default_timeout_seconds)
        else:
            timeout = validate_timeout(timeout_seconds, self.limits)
        exec_id = validate_execution_id(execution_id)

        known = (await self._catalog.columns(connection, schema, obj))["columns"]
        by_name = {c["name"]: c for c in known}
        if columns:
            unknown = [c for c in columns if c not in by_name]
            if unknown:
                raise ExplorerError("INVALID_REQUEST", f"Colonne inconnue : {unknown[0]}", "")
            wanted = set(columns)
            selected = [c for c in known if c["name"] in wanted]  # ordre de position
        else:
            selected = list(known)
        if not selected:
            raise ExplorerError("INVALID_REQUEST", "L'objet n'a aucune colonne.", "")

        return await self._compute(
            connection, selected, mode_name, n, timeout, exec_id, schema=schema, obj=obj
        )

    async def compute_source(
        self,
        connection: str,
        source: str,
        selected: list[dict[str, Any]],
        *,
        mode: object = "sample",
        sample_rows: object = None,
        confirm: object = False,
        timeout_seconds: object = None,
        execution_id: object = None,
    ) -> dict[str, Any]:
        """Statistiques d'une expression FROM (table derivee, lot 8) aux colonnes connues."""
        mode_name, n = self._validate(mode, sample_rows, confirm)  # avant toute requete
        if timeout_seconds is None:
            timeout = float(self.limits.stats_default_timeout_seconds)
        else:
            timeout = validate_timeout(timeout_seconds, self.limits)
        exec_id = validate_execution_id(execution_id)
        if not selected:
            raise ExplorerError("INVALID_REQUEST", "Le résultat n'a aucune colonne.", "")
        return await self._compute(
            connection, selected, mode_name, n, timeout, exec_id, source=source
        )

    async def _compute(
        self,
        connection: str,
        selected: list[dict[str, Any]],
        mode_name: str,
        n: int | None,
        timeout: float,
        exec_id: str,
        *,
        schema: str = "",
        obj: str = "",
        source: str | None = None,
    ) -> dict[str, Any]:
        start = time.monotonic()
        deadline = start + timeout
        results: dict[int, dict[str, Any]] = {i: {} for i in range(len(selected))}
        rows_read = 0
        queries = 0
        with self._executor.group(exec_id):
            offset = 0
            for group in chunks(selected):
                remaining = deadline - time.monotonic()
                if remaining <= 0:  # un seul timeout global (EXG-L7-10)
                    raise ExplorerError(
                        "TIMEOUT", f"Les statistiques ont dépassé le délai de {timeout:g} s.", ""
                    )
                sql, layout = build_stats_sql(
                    schema,
                    obj,
                    [(c["name"], type_family(c["type"])) for c in group],
                    n,
                    source=source,
                )
                result = await self._executor.execute(
                    connection, sql, max_rows=1, timeout=remaining, execution_id=exec_id
                )
                queries += 1
                row = result.rows[0]
                for metric, value in zip(layout, row, strict=True):
                    if metric is None:
                        rows_read = max(rows_read, int(value))
                    else:
                        results[offset + metric.column][metric.key] = value
                offset += len(group)

        out_columns = []
        for index, column in enumerate(selected):
            raw = results[index]
            non_null = int(raw["nonNull"])
            nulls = rows_read - non_null
            entry: dict[str, Any] = {
                "name": column["name"],
                "type": column["type"],
                "family": type_family(column["type"]),
                "nonNull": non_null,
                "nulls": nulls,
                "nullRate": (nulls / rows_read) if rows_read else None,
                "distinct": int(raw["distinct"]) if raw.get("distinct") is not None else None,
            }
            for key in ("min", "max", "avg", "stddev"):
                if key in raw:
                    # Moyenne ou ecart-type non definis (ex. une seule valeur : Vertica renvoie
                    # NaN, observe sur Vertica 25.4) -> null, affiche « — » par l'interface.
                    undefined = key in ("avg", "stddev") and _is_nan(raw[key])
                    entry[key] = None if undefined else _as_text(raw[key])
            for key in ("minLength", "maxLength", "trues", "falses"):
                if key in raw:
                    entry[key] = int(raw[key]) if raw[key] is not None else None
            out_columns.append(entry)

        exact = mode_name == "full" or (n is not None and rows_read < n)
        return {
            "executionId": exec_id,
            "mode": mode_name,
            "method": METHOD_FULL if mode_name == "full" else METHOD_SAMPLE,
            "sampleRows": rows_read,
            "requestedSampleRows": n,
            "exact": exact,
            "queries": queries,
            "elapsedMs": round((time.monotonic() - start) * 1000),
            "columns": out_columns,
        }
