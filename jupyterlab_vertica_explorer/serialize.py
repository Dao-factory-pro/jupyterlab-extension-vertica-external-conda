"""Serialisation des valeurs pour le navigateur (RT-12, EXG-L6-06).

Regles :
- NULL -> JSON ``null`` (distinct de la chaine ``"NULL"``) ;
- decimaux et entiers hors de la plage exacte d'un nombre JSON -> chaine ;
- dates et heures -> ISO 8601 ;
- binaires -> hexadecimal ;
- intervalles -> texte lisible (``1 year 2 months 3 days 04:05:06``) ;
- tableaux, ensembles et lignes -> chaine JSON (guillemets doubles) ;
- textes et hexadecimal tronques a 1 000 caracteres, avec indicateur de troncature.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import uuid
from decimal import Decimal
from typing import Any

MAX_TEXT = 1000
# Au-dela, un entier n'est plus represente exactement par un nombre JSON (IEEE 754).
MAX_SAFE_INT = 2**53 - 1


def _truncate(text: str) -> tuple[str, bool]:
    if len(text) > MAX_TEXT:
        return text[:MAX_TEXT], True
    return text, False


def format_interval(
    years: int = 0,
    months: int = 0,
    days: int = 0,
    hours: int = 0,
    minutes: int = 0,
    seconds: int = 0,
    microseconds: int = 0,
) -> str:
    """Intervalle lisible et stable : ``1 year 2 months 3 days 04:05:06``."""
    parts: list[str] = []
    for amount, unit in ((years, "year"), (months, "month"), (days, "day")):
        if amount:
            parts.append(f"{amount} {unit}{'' if abs(amount) == 1 else 's'}")
    clock = ""
    if hours or minutes or seconds or microseconds or not parts:
        sign = "-" if min(hours, minutes, seconds, microseconds) < 0 else ""
        h, m, s, us = abs(hours), abs(minutes), abs(seconds), abs(microseconds)
        clock = f"{sign}{h:02d}:{m:02d}:{s:02d}" + (f".{us:06d}" if us else "")
    return " ".join([*parts, clock] if clock else parts)


def _json_default(value: Any) -> Any:
    converted, _ = serialize_value(value)
    return converted


def serialize_value(value: Any) -> tuple[Any, bool]:
    """Renvoie ``(valeur JSON, tronquee)``."""
    if value is None:
        return None, False
    if isinstance(value, bool):
        return value, False
    if isinstance(value, int):
        if -MAX_SAFE_INT <= value <= MAX_SAFE_INT:
            return value, False
        return str(value), False
    if isinstance(value, float):
        if math.isfinite(value):
            return value, False
        return ("NaN" if math.isnan(value) else ("Infinity" if value > 0 else "-Infinity")), False
    if isinstance(value, Decimal):
        # Notation positionnelle (jamais d'exposant) : les 30 chiffres sont conserves.
        return (format(value, "f") if value.is_finite() else str(value)), False
    if isinstance(value, str):
        return _truncate(value)
    if isinstance(value, bytes | bytearray | memoryview):
        return _truncate(bytes(value).hex())
    if isinstance(value, dt.datetime | dt.date | dt.time):
        return value.isoformat(), False
    if isinstance(value, dt.timedelta):
        total = value.days * 86400 + value.seconds
        sign = -1 if total < 0 else 1
        total = abs(total)
        return format_interval(
            days=sign * (total // 86400),
            hours=sign * (total % 86400 // 3600),
            minutes=sign * (total % 3600 // 60),
            seconds=sign * (total % 60),
            microseconds=value.microseconds,
        ), False
    if type(value).__name__ == "relativedelta":  # dateutil, renvoye par vertica_python
        return format_interval(
            years=value.years,
            months=value.months,
            days=value.days,
            hours=value.hours,
            minutes=value.minutes,
            seconds=value.seconds,
            microseconds=value.microseconds,
        ), False
    if isinstance(value, list | tuple | set | frozenset | dict):
        items = sorted(value, key=str) if isinstance(value, set | frozenset) else value
        return _truncate(json.dumps(items, default=_json_default, ensure_ascii=False))
    if isinstance(value, uuid.UUID):
        return str(value), False
    return _truncate(str(value))


def serialize_rows(rows: list[tuple[Any, ...]]) -> tuple[list[list[Any]], list[list[int]]]:
    """Serialise toutes les lignes ; renvoie aussi les paires ``[ligne, colonne]`` tronquees."""
    out: list[list[Any]] = []
    truncated: list[list[int]] = []
    for r, row in enumerate(rows):
        converted: list[Any] = []
        for c, cell in enumerate(row):
            value, cut = serialize_value(cell)
            converted.append(value)
            if cut:
                truncated.append([r, c])
        out.append(converted)
    return out, truncated
