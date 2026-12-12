"""Double build (D-95) : la recette conda et pyproject.toml décrivent les mêmes dépendances.

Aucune dépendance externe : la recette est lue par expressions régulières (elle contient du Jinja).
"""

import json
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RECETTE = (ROOT / "conda-recipe" / "meta.yaml").read_text(encoding="utf-8")
PYPROJECT = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))

# Paquets présents dans la recette sans être des dépendances du projet (versions de l'hôte, et
# bibliothèques natives Kerberos que pip ne sait pas fournir, D-101).
HORS_PYPROJECT = {"python", "jupyterlab", "pip", "nodejs", "pykerberos", "krb5"}


def _norm(spec: str) -> str:
    """Nom normalisé (minuscules, tirets) et spécification sans espaces."""
    nom = re.match(r"\s*([A-Za-z0-9_.\-]+)", spec).group(1)
    reste = spec.strip()[len(nom) :].replace(" ", "")
    return nom.lower().replace("_", "-"), reste


def _bloc(section: str) -> list[str]:
    """Entrées d'une liste de requirements (host ou run), sans commentaire."""
    trouve = re.search(rf"^  {section}:\n((?:    - .*\n)+)", RECETTE, re.M)
    assert trouve is not None, f"section requirements.{section} introuvable"
    entrees = []
    for ligne in trouve.group(1).splitlines():
        entree = ligne.split("#", 1)[0].strip()[2:].strip()
        entrees.append(entree)
    return entrees


def _version_recette() -> str:
    return re.search(r'{% set version = "([^"]+)" %}', RECETTE).group(1)


def test_recette_version_egale_package_json():
    """La version de la recette suit package.json (D-95)."""
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    assert _version_recette() == version


def test_recette_run_reprend_les_dependances_de_pyproject():
    """Chaque dépendance de pyproject.toml figure dans requirements.run, même plage (D-95)."""
    run = {_norm(e) for e in _bloc("run")}
    attendues = {_norm(d) for d in PYPROJECT["project"]["dependencies"]}
    manquantes = attendues - run
    assert not manquantes, f"absentes de requirements.run : {sorted(manquantes)}"


def test_recette_run_sans_dependance_inconnue_de_pyproject():
    """requirements.run ne contient que des dépendances de pyproject.toml ou de l'hôte."""
    run = {_norm(e)[0] for e in _bloc("run")}
    connues = {_norm(d)[0] for d in PYPROJECT["project"]["dependencies"]} | HORS_PYPROJECT
    assert run <= connues, f"inconnues de pyproject.toml : {sorted(run - connues)}"


def test_recette_host_reprend_build_system_et_hook():
    """Les outils de [build-system] et du hook figurent dans requirements.host (D-95)."""
    host = {_norm(e) for e in _bloc("host")}
    outils = list(PYPROJECT["build-system"]["requires"])
    outils += PYPROJECT["tool"]["hatch"]["build"]["hooks"]["jupyter-builder"]["dependencies"]
    manquants = [o for o in outils if _norm(o) not in host]
    assert not manquants, f"absents de requirements.host : {manquants}"


def test_recette_pip_une_seule_fois_dans_le_script():
    """pip n'est appelé qu'une fois, dans le script de la recette, sans deps ni isolation."""
    appels = re.findall(r"pip\s+install", RECETTE)
    assert len(appels) == 1
    assert "--no-deps" in RECETTE and "--no-build-isolation" in RECETTE
