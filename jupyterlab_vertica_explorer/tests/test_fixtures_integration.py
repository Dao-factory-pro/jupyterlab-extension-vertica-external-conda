"""Garde-fou : toute fixture d'integration doit etre exposee par `conftest.py`.

Oubli constate sur Vertica reel (RESULTATS-TI.md, C1) : `preview_schema` n'etait pas importee
dans `conftest.py`, d'ou « fixture not found » pour quatre tests d'integration.
"""

from __future__ import annotations

import ast
import pathlib

TESTS = pathlib.Path(__file__).parent


def _fixtures_defined(path: pathlib.Path) -> set[str]:
    names: set[str] = set()
    for node in ast.parse(path.read_text(encoding="utf-8")).body:
        if isinstance(node, ast.FunctionDef):
            for deco in node.decorator_list:
                target = deco.func if isinstance(deco, ast.Call) else deco
                if isinstance(target, ast.Attribute) and target.attr == "fixture":
                    names.add(node.name)
    return names


def test_toutes_les_fixtures_d_integration_sont_exposees_par_conftest():
    defined = _fixtures_defined(TESTS / "integration_fixtures.py")
    assert {"fixture_schema", "preview_schema", "stats_schema", "cat"} <= defined
    conftest = ast.parse((TESTS / "conftest.py").read_text(encoding="utf-8"))
    imported = {
        alias.name
        for node in ast.walk(conftest)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
    }
    assert defined <= imported, f"fixtures non exposees par conftest.py : {defined - imported}"
