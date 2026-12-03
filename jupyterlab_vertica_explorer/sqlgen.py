"""Generation de SQL : quoting des identifiants (RT-10).

Toute generation de SQL passe par ``quote_ident`` (EXG-L2-06).
"""

from __future__ import annotations

from .errors import ExplorerError


def quote_ident(name: str) -> str:
    """Entoure ``name`` de guillemets doubles en doublant les guillemets internes.

    Refuse un nom vide ou contenant un caractere nul.
    """
    if not isinstance(name, str) or name == "":
        raise ExplorerError("INVALID_REQUEST", "Identifiant SQL vide.", "")
    if "\x00" in name:
        raise ExplorerError("INVALID_REQUEST", "Identifiant SQL invalide (caractère nul).", "")
    return '"' + name.replace('"', '""') + '"'


INDENT = " " * 4


def validate_limit(limit: object) -> int | None:
    """Valide ``limit`` : ``None`` (sans limite) ou un entier >= 1 (EXG-L5-05).

    Les booleens, flottants et chaines sont refuses (``INVALID_REQUEST``).
    """
    if limit is None:
        return None
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
        raise ExplorerError(
            "INVALID_REQUEST", "limit doit être un entier supérieur ou égal à 1 (ou null).", ""
        )
    return limit


def build_select(schema: str, obj: str, columns: list[str], limit: int | None) -> str:
    """Construit un SELECT lisible (EXG-L5-03, EXG-L5-04, EXG-L5-09).

    Tous les identifiants sont quotes, meme simples. Une colonne par ligne, indentee de
    4 espaces, virgule en fin de ligne ; ``FROM schema.objet`` ; ``LIMIT n`` si ``limit``.
    Les colonnes doivent deja avoir ete validees contre le catalogue.
    """
    if not columns:
        raise ExplorerError("INVALID_REQUEST", "Aucune colonne à sélectionner.", "")
    lines = ["SELECT"]
    quoted = [quote_ident(c) for c in columns]
    lines.extend(f"{INDENT}{name}," for name in quoted[:-1])
    lines.append(f"{INDENT}{quoted[-1]}")
    lines.append(f"FROM {quote_ident(schema)}.{quote_ident(obj)}")
    checked = validate_limit(limit)
    if checked is not None:
        lines.append(f"LIMIT {checked}")
    return "\n".join(lines)


def build_preview_sql(schema: str, obj: str, rows: int, offset: int = 0) -> str:
    """``SELECT * FROM "s"."t" LIMIT n`` (EXG-L6-05), puis ``OFFSET k`` si ``k`` > 0 (EXG-L6-13).

    ``rows`` doit etre un entier >= 1 et ``offset`` un entier >= 0.
    """
    if isinstance(rows, bool) or not isinstance(rows, int) or rows < 1:
        raise ExplorerError(
            "INVALID_REQUEST", "rows doit être un entier supérieur ou égal à 1.", ""
        )
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ExplorerError(
            "INVALID_REQUEST", "offset doit être un entier supérieur ou égal à 0.", ""
        )
    sql = f"SELECT * FROM {quote_ident(schema)}.{quote_ident(obj)} LIMIT {rows}"
    return f"{sql} OFFSET {offset}" if offset else sql
