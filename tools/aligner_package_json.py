#!/usr/bin/env python3
"""Aligne les dependances de package.json sur ce que propose VOTRE registre npm (D-94).

Pour chaque dependance directe (dependencies, devDependencies, resolutions), le script demande a
Yarn (``jlpm npm info``) les versions publiees sur votre registre, dit si une version satisfait la
plage demandee, et sinon propose la version disponible la plus proche. Il n'ecrit **jamais** dans
le depot : avec ``--ecrire FICHIER`` il ecrit une copie modifiee de package.json, a utiliser en
local (voir docs/installation.md).

Le script n'a aucun acces reseau propre : c'est Yarn qui contacte le registre, avec la
configuration, l'authentification et les certificats deja prevus pour votre poste (~/.yarnrc.yml,
YARN_NPM_REGISTRY_SERVER, YARN_NPM_AUTH_TOKEN, NODE_EXTRA_CA_CERTS). Seuls les noms de paquets de
package.json sont demandes. Outil hors poste, hors paquet livre.

Usage (depuis la racine du depot ; --package peut viser un autre package.json du meme projet) :
    python tools/aligner_package_json.py
    python tools/aligner_package_json.py --ecrire /tmp/package.interne.json
    python tools/aligner_package_json.py --registry <adresse du registre npm>

Les plages gerees : exacte, ^, ~, x/*, >= > <= <, combinaisons par espace et « || ».
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

SECTIONS = ("dependencies", "devDependencies", "resolutions")
Version = tuple[int, int, int]
_VERSION = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$")


# ------------------------------------------------------------------ semver minimal
def parse_version(text: str) -> tuple[Version, bool] | None:
    """(x, y, z) et « est une pre-version » ; None si le texte n'est pas une version."""
    m = _VERSION.match(text.strip())
    if not m:
        return None
    return (int(m[1]), int(m[2]), int(m[3])), m[4] is not None


def _partial(text: str) -> tuple[list[int | None], bool]:
    """« 1.2 », « 1.x », « * » -> parties (None = joker) ; vrai si une pre-version est citee."""
    text = text.strip().lstrip("v=")
    pre = "-" in text
    core = text.split("-")[0].split("+")[0]
    parts: list[int | None] = []
    for item in core.split(".")[:3]:
        parts.append(None if item in ("x", "X", "*", "") else int(item))
    while len(parts) < 3:
        parts.append(None)
    return parts, pre


def _bounds(op: str, text: str) -> list[tuple[str, Version]]:
    parts, _ = _partial(text)
    major, minor, patch = parts
    if major is None:
        return []
    low = (major, minor or 0, patch or 0)
    if op in ("", "="):
        if minor is None:
            return [(">=", (major, 0, 0)), ("<", (major + 1, 0, 0))]
        if patch is None:
            return [(">=", (major, minor, 0)), ("<", (major, minor + 1, 0))]
        return [(">=", low), ("<=", low)]
    if op == "^":
        if major > 0 or minor is None:
            high = (major + 1, 0, 0)
        elif minor > 0 or patch is None:
            high = (0, minor + 1, 0)
        else:
            high = (0, 0, (patch or 0) + 1)
        return [(">=", low), ("<", high)]
    if op == "~":
        high = (major, (minor or 0) + 1, 0) if minor is not None else (major + 1, 0, 0)
        return [(">=", low), ("<", high)]
    if op in (">", "<=", "<") and (minor is None or patch is None):
        # >1.2 : au-dela de 1.2.x ; <=1.2 : jusqu'a 1.2.x ; <1.2 : avant 1.2.0
        top = (major + 1, 0, 0) if minor is None else (major, minor + 1, 0)
        if op == ">":
            return [(">=", top)]
        if op == "<=":
            return [("<", top)]
    return [(op, low)]


def _compare(version: Version, op: str, bound: Version) -> bool:
    return {
        ">=": version >= bound,
        ">": version > bound,
        "<=": version <= bound,
        "<": version < bound,
    }[op]


def satisfies(version: str, spec: str) -> bool:
    """Vrai si ``version`` satisfait la plage ``spec`` (sous-ensemble de semver npm)."""
    parsed = parse_version(version)
    if parsed is None:
        return False
    numbers, prerelease = parsed
    spec = spec.strip()
    if spec in ("", "*", "latest", "x"):
        return not prerelease
    for alternative in spec.split("||"):
        alternative = alternative.strip()
        tokens = re.findall(r"(\^|~|>=|<=|>|<|=)?\s*(v?[0-9xX*][0-9A-Za-z.*+-]*)", alternative)
        if not tokens:
            continue
        cited_prerelease = any("-" in t for _, t in tokens)
        if prerelease and not cited_prerelease:
            continue
        ok = True
        for op, token in tokens:
            for bop, bound in _bounds(op, token):
                ok = ok and _compare(numbers, bop, bound)
        if ok:
            return True
    return False


def _key(version: str) -> Version:
    parsed = parse_version(version)
    assert parsed is not None
    return parsed[0]


def propose(spec: str, available: list[str]) -> tuple[str | None, str]:
    """(nouvelle plage, remarque) pour une plage sans version disponible ; None si rien."""
    stable = sorted({v for v in available if (p := parse_version(v)) and not p[1]}, key=_key)
    if not stable:
        return None, "aucune version stable sur le registre"
    parts, _ = _partial(
        re.sub(r"^[\^~<>=\s]+", "", spec.split("||")[0].split()[0] if spec.strip() else "0")
    )
    wanted = parts[0] if parts[0] is not None else _key(stable[-1])[0]
    majors = sorted({_key(v)[0] for v in stable})
    major = min(majors, key=lambda m: (abs(m - wanted), -m))
    chosen = [v for v in stable if _key(v)[0] == major][-1]
    prefix = spec.strip()[0] if spec.strip()[:1] in ("^", "~") else ""
    note = "même majeure" if major == wanted else f"CHANGEMENT DE MAJEURE ({wanted} -> {major})"
    return f"{prefix}{chosen}", note


# ------------------------------------------------------------------ registre (via Yarn)
class NotFoundError(Exception):
    """Le registre ne connait pas ce paquet."""


def make_lookup(
    project: Path, registry: str | None, command: str = "jlpm"
) -> Callable[[str], dict[str, Any]]:
    """Fonction ``nom -> {"versions": {...}}`` qui interroge le registre par ``jlpm npm info``."""
    env = dict(os.environ)
    if registry:
        env["YARN_NPM_REGISTRY_SERVER"] = registry

    def lookup(name: str) -> dict[str, Any]:
        done = subprocess.run(
            [command, "npm", "info", name, "--json", "-f", "versions"],
            cwd=project,
            env=env,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        if done.returncode != 0:
            text = (done.stdout + done.stderr).strip()
            if "not found" in text.lower() or "404" in text:
                raise NotFoundError(name)
            raise RuntimeError(text.splitlines()[-1][:120] if text else "echec")
        versions = json.loads(done.stdout).get("versions", [])
        return {"versions": {v: {} for v in versions}}

    return lookup


# ------------------------------------------------------------------ rapport
def analyse(
    package: dict[str, Any], lookup: Callable[[str], dict[str, Any]]
) -> tuple[list[dict[str, str]], dict[str, dict[str, str]]]:
    """Lignes du rapport et correctifs proposes {section: {nom: plage}}."""
    rows: list[dict[str, str]] = []
    fixes: dict[str, dict[str, str]] = {}
    for section in SECTIONS:
        for name, spec in sorted(package.get(section, {}).items()):
            if not isinstance(spec, str) or re.match(r"^(file|link|git|http|npm:|workspace)", spec):
                rows.append(
                    {"section": section, "name": name, "spec": str(spec), "state": "ignoré"}
                )
                continue
            try:
                available = list(lookup(name).get("versions", {}))
            except NotFoundError:
                rows.append(
                    {
                        "section": section,
                        "name": name,
                        "spec": spec,
                        "state": "ABSENT (inconnu du registre)",
                    }
                )
                continue
            except Exception as exc:  # reseau, certificat, JSON invalide
                rows.append(
                    {
                        "section": section,
                        "name": name,
                        "spec": spec,
                        "state": f"ERREUR ({type(exc).__name__})",
                    }
                )
                continue
            best = [v for v in available if satisfies(v, spec)]
            if best:
                top = sorted(best, key=_key)[-1]
                rows.append(
                    {"section": section, "name": name, "spec": spec, "state": f"ok ({top})"}
                )
                continue
            new, note = propose(spec, available)
            if new is None:
                rows.append(
                    {
                        "section": section,
                        "name": name,
                        "spec": spec,
                        "state": f"AUCUNE VERSION ({note})",
                    }
                )
            else:
                fixes.setdefault(section, {})[name] = new
                rows.append(
                    {
                        "section": section,
                        "name": name,
                        "spec": spec,
                        "state": f"A CHANGER -> {new} ({note})",
                    }
                )
    return rows, fixes


def warnings(package: dict[str, Any], fixes: dict[str, dict[str, str]]) -> list[str]:
    changed = {n: v for section in fixes.values() for n, v in section.items()}
    notes = []
    if "@bokeh/bokehjs" in changed:
        notes.append(
            "@bokeh/bokehjs change : le paquet Python bokeh doit avoir EXACTEMENT la meme version "
            f"({changed['@bokeh/bokehjs']}) : adaptez 'bokeh==' dans pyproject.toml (copie locale)."
        )
    for name, value in changed.items():
        if name.startswith(("@jupyterlab/", "@lumino/")):
            notes.append(
                f"{name} -> {value} : gardez la meme serie que JupyterLab 4 (build de l'extension)."
            )
    return notes


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--registry", help="adresse du registre npm interne (sinon config Yarn)")
    parser.add_argument("--package", default="package.json", help="package.json a analyser")
    parser.add_argument("--yarn", default="jlpm", help="commande Yarn (defaut : jlpm)")
    parser.add_argument(
        "--ecrire", metavar="FICHIER", help="ecrit une copie alignee (jamais le fichier source)"
    )
    args = parser.parse_args(argv)
    source = Path(args.package)
    package = json.loads(source.read_text(encoding="utf-8"))
    rows, fixes = analyse(package, make_lookup(source.resolve().parent, args.registry, args.yarn))
    width = max((len(r["name"]) for r in rows), default=10)
    for r in rows:
        print(f"{r['section'][:5]:5} {r['name']:{width}} {r['spec']:12} {r['state']}")
    for note in warnings(package, fixes):
        print("ATTENTION :", note)
    problems = [r for r in rows if r["state"].startswith(("ABSENT", "ERREUR", "AUCUNE"))]
    print()
    total = sum(len(v) for v in fixes.values())
    print(f"{total} plage(s) à changer, {len(problems)} paquet(s) introuvable(s) ou en erreur.")
    if args.ecrire:
        target = Path(args.ecrire)
        if target.resolve() == source.resolve():
            print(
                "Refus : n'écrasez pas le package.json du dépôt ; choisissez un autre fichier.",
                file=sys.stderr,
            )
            return 2
        for section, changes in fixes.items():
            package[section].update(changes)
        target.write_text(
            json.dumps(package, indent=4, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        print(f"Copie alignée écrite : {target}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
