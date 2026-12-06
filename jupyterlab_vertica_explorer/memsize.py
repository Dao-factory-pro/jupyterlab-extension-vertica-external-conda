"""Taille en memoire d'une structure Python (lot 19, D-88).

Parcours iteratif des conteneurs usuels ; chaque objet n'est compte qu'une fois (les chaines
partagees ne sont pas comptees deux fois). Mesure par ``sys.getsizeof`` : c'est une estimation
de ce que le cache occupe, pas la memoire exacte du processus.
"""

from __future__ import annotations

import sys
from typing import Any


def deep_size(*roots: Any) -> int:
    seen: set[int] = set()
    total = 0
    stack = list(roots)
    while stack:
        obj = stack.pop()
        if id(obj) in seen:
            continue
        seen.add(id(obj))
        total += sys.getsizeof(obj)
        if isinstance(obj, dict):
            stack.extend(obj.keys())
            stack.extend(obj.values())
        elif isinstance(obj, (list, tuple, set, frozenset)):
            stack.extend(obj)
    return total
