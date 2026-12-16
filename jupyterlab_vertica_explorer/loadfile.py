"""Chargement d'un fichier local au serveur Jupyter dans Vertica (lot 31, D-126).

Exception documentee a RT-01 et RT-02, comme l'editeur SQL (D-45) : c'est le **seul** module qui
construit du SQL d'ecriture (``CREATE TABLE`` et ``COPY``). Garde-fous :
- le SQL est construit ici, jamais recu du navigateur ; identifiants cites, types et options
  sur liste blanche, litteraux echappes ;
- ``confirmWrite`` est obligatoire et la session d'ecriture distincte est la seule utilisee ;
- le fichier est lu **en flux** (blocs de 128 Ko) : un seul COPY, jamais de ligne par ligne ;
- taille bornee (``VEXP_LOAD_MAX_BYTES``, 100 Mo par defaut), rejets bornes (``REJECTMAX``) ;
- un echec annule la transaction du COPY et supprime la table que ce chargement venait de creer.
"""

from __future__ import annotations

import bz2
import csv
import datetime
import gzip
import io
import os
import re
import time
from dataclasses import dataclass
from typing import IO, Any, cast

from .errors import ExplorerError
from .execution import Executor, LoadJob
from .limits import Limits
from .preview import validate_execution_id, validate_timeout
from .sqlgen import quote_ident
from .sqlrun import _query_failed

#: Lignes lues pour deviner delimiteur, en-tete et types ; octets decodes au plus.
SAMPLE_ROWS = 20_000
SAMPLE_BYTES = 8 * 1024 * 1024
PREVIEW_ROWS = 20
PREVIEW_CELL = 200
DELIMITERS = (",", ";", "\t", "|", ":")
QUOTES = ('"', "'", "")
MAX_NULL_LENGTH = 20
MAX_COLUMNS = 1024
MAX_REJECT = 100_000
DEFAULT_REJECT = 100

_TYPE = re.compile(
    r"^(VARCHAR\(\d{1,5}\)|INTEGER|FLOAT|BOOLEAN|DATE|TIMESTAMP|TIMESTAMPTZ"
    r"|NUMERIC\(\d{1,2},\d{1,2}\))$"
)
_INT = re.compile(r"^-?(0|[1-9]\d*)$")
_DEC = re.compile(r"^-?(0|[1-9]\d*)\.(\d+)$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIMESTAMP = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$")
_TIMESTAMPTZ = re.compile(
    r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$"
)


@dataclass(frozen=True)
class FileKind:
    kind: str  # toujours "csv" (Parquet : voir questions ouvertes)
    compression: str | None  # None, "GZIP", "BZIP" ou "ZSTD"


def detect_kind(name: str) -> FileKind:
    """Format d'apres l'extension : CSV (compresse gz, bz2 ou zst, ou non)."""
    lower = name.lower()
    compression = None
    if lower.endswith(".gz"):
        compression, lower = "GZIP", lower[:-3]
    elif lower.endswith(".bz2"):
        compression, lower = "BZIP", lower[:-4]
    elif lower.endswith(".zst"):
        compression, lower = "ZSTD", lower[:-4]
    if lower.endswith((".csv", ".tsv", ".txt", ".psv")):
        return FileKind("csv", compression)
    raise ExplorerError(
        "INVALID_REQUEST",
        "Format de fichier non pris en charge (CSV, CSV compressé en gz, bz2 ou zst).",
        "",
    )


def check_file(os_path: str, limits: Limits) -> int:
    """Taille du fichier ; refuse ce qui n'est pas un fichier ordinaire ou depasse le plafond."""
    if not os.path.isfile(os_path):
        raise ExplorerError("OBJECT_NOT_FOUND", "Fichier introuvable.", "")
    size = os.path.getsize(os_path)
    if size > limits.load_max_bytes:
        raise ExplorerError(
            "LIMIT_EXCEEDED",
            f"Fichier trop gros : {size} octets (maximum : {limits.load_max_bytes}).",
            "",
        )
    return size


def _open_raw(os_path: str, compression: str | None) -> IO[bytes]:
    if compression == "GZIP":
        return cast("IO[bytes]", gzip.open(os_path, "rb"))
    if compression == "BZIP":
        return cast("IO[bytes]", bz2.open(os_path, "rb"))
    if compression == "ZSTD":
        import zstandard  # dependance du paquet ; import tardif (module facultatif au demarrage)

        return cast("IO[bytes]", zstandard.ZstdDecompressor().stream_reader(open(os_path, "rb")))
    return open(os_path, "rb")


# ------------------------------------------------------------------ analyse
def _is_number(value: str) -> bool:
    return bool(_INT.match(value) or _DEC.match(value))


def _is_date(value: str) -> bool:
    if not _DATE.match(value):
        return False
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return False
    return True


def infer_type(values: list[str], null: str) -> tuple[str, str | None]:
    """Type Vertica propose pour une colonne, et un avertissement eventuel (code) ou ``None``.

    Seules les valeurs non vides et differentes de la marque NULL comptent. En cas de doute le type
    retombe sur VARCHAR : rien n'est perdu (EXG-L31-04).
    """
    data = [v for v in values if v != "" and v != null]
    if not data:
        return "VARCHAR(80)", "empty_column"

    def all_match(test: Any) -> bool:
        return all(test(v) for v in data)

    if all_match(lambda v: v.lower() in ("true", "false")):
        return "BOOLEAN", None
    if all_match(lambda v: _INT.match(v) is not None):
        digits = max(len(v.lstrip("-")) for v in data)
        if digits <= 18:
            return "INTEGER", None
        if digits <= 37:
            return "NUMERIC(38,0)", None
    elif all_match(_is_number):
        scale = max(len(m.group(2)) if (m := _DEC.match(v)) else 0 for v in data)
        integer = max(len(v.lstrip("-").split(".")[0]) for v in data)
        # Marge de 3 chiffres entiers : les lignes non vues peuvent etre plus grandes.
        if scale <= 15 and integer + scale + 3 <= 37:
            return f"NUMERIC({integer + scale + 3},{scale})", None
        return "VARCHAR(80)", "number_too_wide"
    if all_match(_is_date):
        return "DATE", None
    if all_match(lambda v: bool(_TIMESTAMP.match(v)) and _is_date(v[:10])):
        return "TIMESTAMP", None
    if all_match(lambda v: bool(_TIMESTAMPTZ.match(v)) and _is_date(v[:10])):
        return "TIMESTAMPTZ", None
    longest = max(len(v.encode("utf-8")) for v in data)
    # Vertica compte en octets : marge du double pour les lignes non vues, au plus 65 000.
    return f"VARCHAR({min(65000, max(80, longest * 2))})", None


def _clean_names(cells: list[str], count: int) -> list[str]:
    names: list[str] = []
    seen: set[str] = set()
    for i in range(count):
        raw = cells[i] if i < len(cells) else ""
        name = " ".join(raw.split())[:128] or f"col_{i + 1}"
        base, n = name, 2
        while name.lower() in seen:
            name = f"{base}_{n}"
            n += 1
        seen.add(name.lower())
        names.append(name)
    return names


def guess_header(rows: list[list[str]]) -> bool:
    """Vrai si la premiere ligne ressemble a des titres : aucune valeur chiffree ou datee, et du
    chiffre ou de la date plus bas dans au moins une colonne, ou des titres tous distincts."""
    if len(rows) < 2:
        return True
    first = rows[0]
    if any(c == "" or _is_number(c) or _is_date(c) for c in first):
        return False
    for i in range(len(first)):
        below = [r[i] for r in rows[1:200] if i < len(r) and r[i] != ""]
        if below and all(_is_number(v) or _is_date(v) for v in below):
            return True
    return len({c.lower() for c in first}) == len(first)


def _sniff_delimiter(text: str, quote: str) -> str:
    lines = [ln for ln in text.splitlines()[:20] if ln.strip() != ""]
    best, best_score = ",", 0
    for candidate in DELIMITERS:
        try:
            counts = [
                len(r) for r in csv.reader(lines, delimiter=candidate, quotechar=quote or None)
            ]
        except csv.Error:
            continue
        if not counts or max(counts) < 2:
            continue
        common = max(set(counts), key=counts.count)
        score = counts.count(common) * 1000 + common
        if score > best_score:
            best, best_score = candidate, score
    return best


def analyze(
    os_path: str,
    name: str,
    limits: Limits,
    *,
    delimiter: str | None = None,
    quote: str = '"',
    header: bool | None = None,
    null: str = "",
) -> dict[str, Any]:
    """Apercu et types proposes d'un fichier (EXG-L31-02, 03, 04)."""
    kind = detect_kind(name)
    size = check_file(os_path, limits)
    base: dict[str, Any] = {
        "format": kind.kind,
        "compression": kind.compression,
        "sizeBytes": size,
        "maxBytes": limits.load_max_bytes,
    }
    if quote not in QUOTES:
        raise ExplorerError("INVALID_REQUEST", "Guillemet invalide.", "")
    if delimiter is not None and delimiter not in DELIMITERS:
        raise ExplorerError("INVALID_REQUEST", "Séparateur invalide.", "")
    warnings: list[str] = []
    try:
        with _open_raw(os_path, kind.compression) as raw:
            head = raw.read(SAMPLE_BYTES)
            complete = len(raw.read(1)) == 0
    except (OSError, EOFError) as exc:
        raise ExplorerError(
            "INVALID_REQUEST", "Fichier illisible ou compressé de façon invalide.", ""
        ) from exc
    bom = head.startswith(b"\xef\xbb\xbf")
    try:
        text = head.decode("utf-8-sig" if bom else "utf-8")
    except UnicodeDecodeError as exc:
        if complete or exc.start < len(head) - 4:
            raise ExplorerError(
                "INVALID_REQUEST", "Le fichier n'est pas encodé en UTF-8.", ""
            ) from exc
        text = head[: exc.start].decode("utf-8-sig" if bom else "utf-8")  # coupure d'un caractere
    if bom:
        warnings.append("bom")
    terminator = "\r\n" if b"\r\n" in head[:65536] else "\n"
    if not complete and "\n" in text:
        text = text[: text.rindex("\n") + 1]  # ligne finale coupee : ignoree
    used = delimiter or _sniff_delimiter(text[:65536], quote)
    try:
        rows = [
            r
            for r in csv.reader(
                io.StringIO(text, newline=""), delimiter=used, quotechar=quote or None
            )
            if r
        ][:SAMPLE_ROWS]
    except csv.Error as exc:
        raise ExplorerError("INVALID_REQUEST", "Fichier CSV illisible.", "") from exc
    if not rows:
        raise ExplorerError("INVALID_REQUEST", "Le fichier est vide.", "")
    has_header = guess_header(rows) if header is None else header
    width = max(len(r) for r in rows[:SAMPLE_ROWS])
    if width > MAX_COLUMNS:
        raise ExplorerError("LIMIT_EXCEEDED", f"Trop de colonnes : {width}.", "")
    names = _clean_names(rows[0] if has_header else [], width)
    body = rows[1:] if has_header else rows
    if any(len(r) != width for r in body):
        warnings.append("ragged")
    columns = []
    for i, column_name in enumerate(names):
        values = [r[i] if i < len(r) else "" for r in body]
        type_, warning = infer_type(values, null)
        if warning:
            warnings.append(f"{warning}:{column_name}")
        columns.append({"name": column_name, "type": type_})
    if not complete:
        warnings.append("sample_partial")
    return {
        **base,
        "delimiter": used,
        "quote": quote,
        "header": has_header,
        "recordTerminator": terminator,
        "columns": columns,
        "rows": [[c[:PREVIEW_CELL] for c in r] for r in body[:PREVIEW_ROWS]],
        "sampledRows": len(body),
        "sampleComplete": complete,
        "warnings": warnings,
    }


# ------------------------------------------------------------------ construction du SQL
def sql_literal(text: str) -> str:
    """Litteral SQL : apostrophes doublees ; ``E'...'`` si tabulation, saut ou antislash."""
    if "\x00" in text:
        raise ExplorerError("INVALID_REQUEST", "Caractère nul interdit.", "")
    if any(c in text for c in "\\\t\r\n"):
        escaped = (
            text.replace("\\", "\\\\")
            .replace("'", "''")
            .replace("\t", "\\t")
            .replace("\r", "\\r")
            .replace("\n", "\\n")
        )
        return f"E'{escaped}'"
    return "'" + text.replace("'", "''") + "'"


@dataclass(frozen=True)
class LoadColumn:
    name: str
    type: str | None = None


def parse_columns(raw: object, mode: str) -> list[LoadColumn]:
    if not isinstance(raw, list) or not raw or len(raw) > MAX_COLUMNS:
        raise ExplorerError("INVALID_REQUEST", "Liste de colonnes invalide.", "")
    out: list[LoadColumn] = []
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str):
            raise ExplorerError("INVALID_REQUEST", "Liste de colonnes invalide.", "")
        type_ = item.get("type")
        if mode == "create":
            normalized = str(type_ or "").strip().upper().replace(" ", "")
            if not _TYPE.match(normalized):
                raise ExplorerError("INVALID_REQUEST", "Type de colonne non autorisé.", "")
            out.append(LoadColumn(item["name"], normalized))
        else:
            out.append(LoadColumn(item["name"]))
    return out


def build_statements(
    *,
    schema: str,
    table: str,
    mode: str,
    columns: list[LoadColumn],
    kind: FileKind,
    delimiter: str,
    quote: str,
    null: str,
    header: bool,
    terminator: str,
    reject_max: int,
) -> tuple[str | None, str, str | None]:
    """``(create_sql, copy_sql, drop_sql)`` d'un chargement."""
    target = f"{quote_ident(schema)}.{quote_ident(table)}"
    create_sql = drop_sql = None
    if mode == "create":
        defs = ",\n    ".join(f"{quote_ident(c.name)} {c.type}" for c in columns)
        create_sql = f"CREATE TABLE {target} (\n    {defs}\n)"
        drop_sql = f"DROP TABLE IF EXISTS {target}"
    names = ", ".join(quote_ident(c.name) for c in columns)
    parts = [f"COPY {target} ({names}) FROM STDIN"]
    if kind.compression:
        parts.append(kind.compression)
    parts.append(f"DELIMITER {sql_literal(delimiter)}")
    if terminator != "\n":
        parts.append(f"RECORD TERMINATOR {sql_literal(terminator)}")
    if quote:
        parts.append(f"ENCLOSED BY {sql_literal(quote)}")
    # CSV : l'antislash est un caractere comme un autre (chemins Windows), pas un echappement.
    parts.append("NO ESCAPE")
    parts.append(f"NULL {sql_literal(null)}")
    if header:
        parts.append("SKIP 1")
    parts.append("ABORT ON ERROR" if reject_max == 0 else f"REJECTMAX {reject_max}")
    return create_sql, "\n".join(parts), drop_sql


def _bool(value: object, name: str, default: bool = False) -> bool:
    if value is None:
        return default
    if not isinstance(value, bool):
        raise ExplorerError("INVALID_REQUEST", f"{name} doit être vrai ou faux.", "")
    return value


class LoadService:
    def __init__(self, executor: Executor, limits: Limits | None = None) -> None:
        self._executor = executor
        self.limits = limits or Limits()

    def analyze(self, os_path: str, name: str, options: dict[str, Any]) -> dict[str, Any]:
        header = options.get("header")
        if header is not None and not isinstance(header, bool):
            raise ExplorerError("INVALID_REQUEST", "header doit être vrai ou faux.", "")
        null = options.get("null", "")
        if not isinstance(null, str) or len(null) > MAX_NULL_LENGTH:
            raise ExplorerError("INVALID_REQUEST", "Valeur NULL invalide.", "")
        quote = options.get("quote", '"')
        return analyze(
            os_path,
            name,
            self.limits,
            delimiter=options.get("delimiter") or None,
            quote=quote if isinstance(quote, str) else '"',
            header=header,
            null=null,
        )

    async def load(
        self,
        connection: str,
        os_path: str,
        name: str,
        body: dict[str, Any],
    ) -> dict[str, Any]:
        kind = detect_kind(name)
        size = check_file(os_path, self.limits)
        mode = body.get("mode")
        if mode not in ("create", "append"):
            raise ExplorerError("INVALID_REQUEST", "mode doit valoir create ou append.", "")
        schema, table = body.get("schema"), body.get("table")
        if not isinstance(schema, str) or not isinstance(table, str):
            raise ExplorerError("INVALID_REQUEST", "schema et table requis.", "")
        columns = (
            parse_columns(body.get("columns"), mode)
            if kind.kind == "csv" or mode == "create"
            else []
        )
        delimiter = body.get("delimiter") or ","
        quote = body.get("quote", '"')
        null = body.get("null", "")
        terminator = body.get("recordTerminator", "\n")
        if delimiter not in DELIMITERS or quote not in QUOTES or terminator not in ("\n", "\r\n"):
            raise ExplorerError("INVALID_REQUEST", "Options de fichier invalides.", "")
        if not isinstance(null, str) or len(null) > MAX_NULL_LENGTH:
            raise ExplorerError("INVALID_REQUEST", "Valeur NULL invalide.", "")
        reject = body.get("rejectMax", DEFAULT_REJECT)
        if isinstance(reject, bool) or not isinstance(reject, int) or not 0 <= reject <= MAX_REJECT:
            raise ExplorerError("INVALID_REQUEST", "rejectMax invalide.", "")
        create_sql, copy_sql, drop_sql = build_statements(
            schema=schema,
            table=table,
            mode=mode,
            columns=columns,
            kind=kind,
            delimiter=delimiter,
            quote=quote,
            null=null,
            header=_bool(body.get("header"), "header", True),
            terminator=terminator,
            reject_max=reject,
        )
        if _bool(body.get("dryRun"), "dryRun"):
            return {"createSql": create_sql, "copySql": copy_sql, "sizeBytes": size}
        if not self.limits.sql_allow_write:
            raise ExplorerError(
                "INVALID_REQUEST",
                "Le chargement de fichiers est désactivé (VEXP_SQL_ALLOW_WRITE=0).",
                "",
            )
        if body.get("confirmWrite") is not True:
            raise ExplorerError(
                "CONFIRMATION_REQUIRED", "Ce chargement modifie la base : confirmation requise.", ""
            )
        timeout = validate_timeout(body.get("timeoutSeconds"), self.limits)
        exec_id = validate_execution_id(body.get("executionId"))
        start = time.monotonic()
        try:
            result = await self._executor.execute(
                connection,
                "",
                max_rows=1,
                timeout=timeout,
                execution_id=exec_id,
                write=True,
                load=LoadJob(os_path, copy_sql, create_sql, drop_sql),
            )
        except ExplorerError as exc:
            raise _query_failed(exc) from exc
        loaded, rejected = result.rows[0] if result.rows else (0, 0)
        return {
            "executionId": exec_id,
            "loaded": loaded,
            "rejected": rejected,
            "created": mode == "create",
            "schema": schema,
            "table": table,
            "sizeBytes": size,
            "elapsedMs": round((time.monotonic() - start) * 1000),
        }
