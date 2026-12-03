"""Build conda uniquement (D-C1) : pas de wheel pip, version de recette, pas de pip hors recette."""

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]

# Un CA d'un lot terminé doit avoir un test dont le nom contient son identifiant (RT-18).


def test_CA_L10_06_outil_wheel_tout_compris_retire():
    """CA-L10-06 retiré (D-C1) : l'outil de wheel « tout compris » et ses tests n'existent plus."""
    assert not (ROOT / "tools" / "build_fat_wheel.py").exists()
    assert not (ROOT / "tests" / "test_build_fat_wheel.py").exists()


def test_recette_conda_version_egale_package_json():
    """La version de conda-recipe/meta.yaml suit package.json (D-C1)."""
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    recette = (ROOT / "conda-recipe" / "meta.yaml").read_text(encoding="utf-8")
    trouve = re.search(r'{% set version = "([^"]+)" %}', recette)
    assert trouve is not None
    assert trouve.group(1) == version


def test_build_conda_sans_pip_hors_recette():
    """Makefile et workflows n'appellent pas pip : seule la recette conda le fait."""
    fichiers = [ROOT / "Makefile", *sorted((ROOT / ".github" / "workflows").glob("*.yml"))]
    for chemin in fichiers:
        texte = chemin.read_text(encoding="utf-8")
        assert not re.search(r"\bpip(3)?\s+install\b|python\s+-m\s+build\b", texte), chemin.name
