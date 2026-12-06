"""Colonnes du catalogue stockees de facon compacte (lot 20, D-90).

Une entree par table ou vue, rangee **en colonnes** plutot qu'une fiche par colonne :

    (noms, types, nullabilites, positions)

- ``noms`` et ``types`` : tuples de chaines **partagees** (un meme ``int`` ou ``id`` n'existe
  qu'une fois en memoire pour tout le catalogue) ;
- ``nullabilites`` : un octet 0/1 par colonne ;
- ``positions`` : ``None`` quand elles valent 1, 2, 3... dans l'ordre (cas courant), sinon un tuple.

Les reponses de l'API ne changent pas : ``unpack`` refait les dictionnaires, une table a la fois.
La taille depend du nombre de colonnes, non plus du nombre de dictionnaires : environ 24 octets
par colonne au lieu de 300 sur un catalogue d'un million de colonnes.
"""

from __future__ import annotations

from typing import Any

Packed = tuple[tuple[str, ...], tuple[str, ...], bytes, tuple[int, ...] | None]


class ColumnBuilder:
    """Accumule les colonnes lues au fil de l'eau, sans garder les lignes du curseur."""

    def __init__(self) -> None:
        self._pool: dict[str, str] = {}
        self._tables: dict[tuple[str, str], tuple[list[str], list[str], bytearray, list[int]]] = {}

    def _share(self, text: Any) -> str:
        value = str(text)
        return self._pool.setdefault(value, value)

    def add(
        self, schema: Any, table: Any, column: Any, dtype: Any, nullable: bool, position: int
    ) -> None:
        key = (self._share(schema), self._share(table))
        entry = self._tables.get(key)
        if entry is None:
            entry = ([], [], bytearray(), [])
            self._tables[key] = entry
        entry[0].append(self._share(column))
        entry[1].append(self._share(dtype))
        entry[2].append(1 if nullable else 0)
        entry[3].append(position)

    def freeze(self) -> dict[tuple[str, str], Packed]:
        """Entrees finales, triees par position ; vide le constructeur table apres table."""
        out: dict[tuple[str, str], Packed] = {}
        for key in list(self._tables):
            names, types, nulls, positions = self._tables.pop(key)
            if positions != sorted(positions):
                order = sorted(range(len(positions)), key=positions.__getitem__)
                names = [names[i] for i in order]
                types = [types[i] for i in order]
                nulls = bytearray(nulls[i] for i in order)
                positions = [positions[i] for i in order]
            regular = all(p == i + 1 for i, p in enumerate(positions))
            out[key] = (
                tuple(names),
                tuple(types),
                bytes(nulls),
                None if regular else tuple(positions),
            )
        self._pool.clear()
        return out


def count(packed: Packed) -> int:
    return len(packed[0])


def position(packed: Packed, index: int) -> int:
    positions = packed[3]
    return index + 1 if positions is None else positions[index]


def unpack(packed: Packed | None, limit: int | None = None) -> list[dict[str, Any]]:
    """Dictionnaires ``{name, type, nullable, position}`` d'une table, par position."""
    if packed is None:
        return []
    names, types, nulls, _ = packed
    size = len(names) if limit is None else min(limit, len(names))
    return [
        {
            "name": names[i],
            "type": types[i],
            "nullable": bool(nulls[i]),
            "position": position(packed, i),
        }
        for i in range(size)
    ]
