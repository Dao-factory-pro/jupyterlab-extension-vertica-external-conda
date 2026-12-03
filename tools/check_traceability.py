#!/usr/bin/env python3
"""Verifie que chaque CA des lots `termine` apparait dans un fichier de test (RT-18).

Usage : python tools/check_traceability.py [RACINE]
Code de sortie : 0 si tout est couvert, 1 sinon, 2 en cas d'erreur d'usage.
"""

from __future__ import annotations

import re
import sys
import unicodedata
from pathlib import Path

CA_RE = re.compile(r"CA-L\d+-\d+")
# Dans les tests, "CA_L0_04" (nom de fonction) est equivalent a "CA-L0-04".
CA_TEST_RE = re.compile(r"CA[-_]L\d+[-_]\d+")
STATUS_RE = re.compile(r"^\s*-\s*\*\*Statut\*\*\s*:\s*(.+?)\s*$", re.MULTILINE)
CA_DEF_RE = re.compile(r"^\s*-\s*\*\*(CA-L\d+-\d+)\*\*", re.MULTILINE)
TEST_SUFFIXES = {".py", ".ts", ".tsx"}
IGNORED_DIRS = {"node_modules", ".git", "lib", "labextension", ".venv", "__pycache__"}


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def finished_cas(specs_dir: Path) -> dict[str, Path]:
    """CA definis dans les fiches de lot dont le statut est `termine`."""
    result: dict[str, Path] = {}
    for fiche in sorted(specs_dir.glob("lot-*.md")):
        text = fiche.read_text(encoding="utf-8")
        match = STATUS_RE.search(text)
        if match is None or _normalize(match.group(1)) != "termine":
            continue
        for ca in CA_DEF_RE.findall(text):
            result[ca] = fiche
    return result


def _is_test_file(path: Path, root: Path) -> bool:
    if path.suffix not in TEST_SUFFIXES:
        return False
    rel = path.relative_to(root)
    if set(rel.parts) & IGNORED_DIRS:
        return False
    name = path.name
    return (
        "tests" in rel.parts
        or "__tests__" in rel.parts
        or "ui-tests" in rel.parts
        or name.startswith("test_")
        or ".spec." in name
        or ".test." in name
    )


def referenced_cas(root: Path) -> set[str]:
    found: set[str] = set()
    for path in root.rglob("*"):
        if path.is_file() and _is_test_file(path, root):
            text = path.read_text(encoding="utf-8", errors="replace")
            found.update(m.replace("_", "-") for m in CA_TEST_RE.findall(text))
    return found


def missing_cas(root: Path) -> list[tuple[str, Path]]:
    required = finished_cas(root / "specs")
    covered = referenced_cas(root)
    return [(ca, fiche) for ca, fiche in sorted(required.items()) if ca not in covered]


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) > 1:
        print(__doc__, file=sys.stderr)
        return 2
    root = Path(args[0]) if args else Path(__file__).resolve().parent.parent
    if not (root / "specs").is_dir():
        print(f"Dossier specs/ introuvable dans {root}", file=sys.stderr)
        return 2
    missing = missing_cas(root)
    for ca, fiche in missing:
        print(f"CA sans test : {ca} ({fiche.name})")
    if missing:
        return 1
    print("Traçabilité : tous les CA des lots terminés sont couverts.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
