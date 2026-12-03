"""Analyse lexicale minimale du SQL saisi par l'utilisateur (lot 8, EXG-L8-02 et EXG-L8-03).

Ce n'est pas un analyseur SQL : il sert uniquement a reperer ce qui est du code (hors chaines,
identifiants et commentaires) pour compter les instructions et reconnaitre le premier mot.
La securite des lectures repose sur la session en lecture seule de Vertica (RT-01), pas ici.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from .errors import ExplorerError

MAX_SQL_LENGTH = 100_000

_FIRST_WORD = re.compile(r"^[\s(]*([A-Za-z_]+)")
_DOLLAR_TAG = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$")
_READ_WORDS = {"select", "with", "explain", "show"}

Kind = Literal["read", "write"]


def mask_code(sql: str) -> str:
    """Meme longueur que ``sql`` ; chaines, identifiants et commentaires y sont blanchis."""
    out = list(sql)
    i, n = 0, len(sql)

    def blank(start: int, end: int) -> None:
        for k in range(start, min(end, n)):
            if out[k] not in "\n\r":
                out[k] = " "

    while i < n:
        c = sql[i]
        if c == "'" or c == '"':
            j = i + 1
            while j < n:
                if sql[j] == c:
                    if j + 1 < n and sql[j + 1] == c:  # guillemet double echappe
                        j += 2
                        continue
                    break
                j += 1
            blank(i, j + 1)
            i = j + 1
        elif c == "-" and sql.startswith("--", i):
            j = sql.find("\n", i)
            j = n if j < 0 else j
            blank(i, j)
            i = j
        elif c == "/" and sql.startswith("/*", i):
            j = sql.find("*/", i + 2)
            j = n if j < 0 else j + 2
            blank(i, j)
            i = j
        elif c == "$" and (m := _DOLLAR_TAG.match(sql, i)):
            tag = m.group(0)
            j = sql.find(tag, m.end())
            j = n if j < 0 else j + len(tag)
            blank(i, j)
            i = j
        else:
            i += 1
    return "".join(out)


@dataclass(frozen=True)
class Prepared:
    """Instruction unique, sans ``;`` final, et son classement."""

    sql: str
    kind: Kind
    first_word: str


def prepare(sql: object) -> Prepared:
    """Valide ``sql`` (une seule instruction non vide) et la classe lecture / modification."""
    if not isinstance(sql, str) or not sql.strip():
        raise ExplorerError("INVALID_REQUEST", "La requête SQL est vide.", "")
    if len(sql) > MAX_SQL_LENGTH:
        raise ExplorerError(
            "INVALID_REQUEST",
            f"Requête trop longue (plus de {MAX_SQL_LENGTH} caractères).",
            "",
        )
    if "\x00" in sql:
        raise ExplorerError("INVALID_REQUEST", "La requête contient un caractère nul.", "")
    masked = mask_code(sql)
    cut = masked.find(";")
    if cut >= 0:
        if masked[cut + 1 :].strip():
            raise ExplorerError(
                "INVALID_REQUEST",
                "Une seule requête à la fois : sélectionnez une seule requête "
                "(ou placez le curseur dans celle à lancer).",
                "",
            )
        sql, masked = sql[:cut], masked[:cut]
    statement = sql.strip()
    match = _FIRST_WORD.match(masked)
    if not statement or match is None:
        raise ExplorerError("INVALID_REQUEST", "La requête SQL est vide.", "")
    word = match.group(1).lower()
    return Prepared(statement, "read" if word in _READ_WORDS else "write", word)
