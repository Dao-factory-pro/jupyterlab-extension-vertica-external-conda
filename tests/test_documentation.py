"""Documentation : schemas a jour, liens valides, aucun document orphelin.

Point d'entree humain : ``docs/synthese.md``. Il doit renvoyer vers chaque document de ``docs/``
(archives comprises) et chaque fiche de lot ; chaque schema SVG doit etre affiche quelque part.
"""

from __future__ import annotations

import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
SYNTHESE = ROOT / "docs" / "synthese.md"

MD_LINK = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
FENCE = re.compile(r"```.*?```", re.S)
INLINE = re.compile(r"`[^`\n]*`")


def _markdown_files() -> list[pathlib.Path]:
    files = [
        ROOT / n
        for n in ("README.md", "CONTRIBUTING.md", "RELEASE.md", "AGENTS.md", "CHANGELOG.md")
    ]
    files += sorted((ROOT / "docs").rglob("*.md"))
    files += sorted((ROOT / "specs").glob("*.md"))
    return [f for f in files if f.exists()]


def _links(path: pathlib.Path) -> list[str]:
    text = INLINE.sub("", FENCE.sub("", path.read_text(encoding="utf-8")))
    return MD_LINK.findall(text)


def _local_targets(path: pathlib.Path) -> list[pathlib.Path]:
    out = []
    for link in _links(path):
        if link.startswith(("http://", "https://", "mailto:", "#")):
            continue
        out.append((path.parent / link.split("#", 1)[0]).resolve())
    return out


def test_les_schemas_sont_a_jour():
    done = subprocess.run(
        [sys.executable, str(ROOT / "tools" / "build_schemas.py"), "--check"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stdout + done.stderr


def test_tous_les_liens_relatifs_existent():
    cassés = []
    for md in _markdown_files():
        for link in _links(md):
            if link.startswith(("http://", "https://", "mailto:", "#")):
                continue
            cible = (md.parent / link.split("#", 1)[0]).resolve()
            if not cible.exists():
                cassés.append(f"{md.relative_to(ROOT)} -> {link}")
    assert not cassés, "Liens cassés :\n" + "\n".join(cassés)


def test_la_synthese_renvoie_vers_chaque_document_et_chaque_lot():
    assert SYNTHESE.exists(), "docs/synthese.md est le point d'entrée"
    cibles = set(_local_targets(SYNTHESE))
    attendus = [p for p in (ROOT / "docs").rglob("*.md") if p != SYNTHESE]
    attendus += sorted((ROOT / "specs").glob("lot-*.md"))
    attendus += [
        ROOT / "README.md",
        ROOT / "AGENTS.md",
        ROOT / "CONTRIBUTING.md",
        ROOT / "RELEASE.md",
    ]
    manquants = sorted(str(p.relative_to(ROOT)) for p in attendus if p.resolve() not in cibles)
    assert not manquants, "docs/synthese.md ne renvoie pas vers : " + ", ".join(manquants)


def test_chaque_schema_est_affiche_dans_un_document():
    affiches = set()
    for md in _markdown_files():
        affiches.update(_local_targets(md))
    sans_page = sorted(
        p.name for p in (ROOT / "docs" / "schemas").glob("*.svg") if p.resolve() not in affiches
    )
    assert not sans_page, "Schémas qu'aucun document n'affiche : " + ", ".join(sans_page)
