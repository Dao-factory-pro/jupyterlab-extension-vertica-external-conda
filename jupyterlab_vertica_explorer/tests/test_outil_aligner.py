"""Tests de ``tools/aligner_package_json.py`` (D-94) : semver, propositions, source intacte."""

from __future__ import annotations

import importlib.util
import json
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location(
    "aligner", ROOT / "tools" / "aligner_package_json.py"
)
assert _spec is not None and _spec.loader is not None
aligner = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(aligner)


@pytest.mark.parametrize(
    ("version", "spec", "expected"),
    [
        ("15.15.0", "^15.0.0", True),
        ("16.0.0", "^15.0.0", False),
        ("16.2.1", "^16.0.0", True),
        ("0.2.5", "^0.2.3", True),
        ("0.3.0", "^0.2.3", False),
        ("5.5.4", "~5.5.4", True),
        ("5.6.0", "~5.5.4", False),
        ("3.17.5", "3.17.5", True),
        ("3.17.6", "3.17.5", False),
        ("2.0.1", ">=1.2.0 <3.0.0", True),
        ("3.0.0", ">=1.2.0 <3.0.0", False),
        ("1.0.0", "1.x", True),
        ("2.0.0", "1.x || 2.x", True),
        ("9.9.9", "*", True),
        ("2.0.0-beta.1", "^2.0.0", False),  # une pre-version n'est pas retenue par defaut
        ("2.0.0-beta.1", "^2.0.0-beta.0", True),
    ],
)
def test_plages_semver(version, spec, expected):
    assert aligner.satisfies(version, spec) is expected


def test_propose_la_majeure_la_plus_proche_sans_prerelease():
    available = ["14.0.0", "16.0.0", "16.2.1", "17.0.0-rc.1"]
    assert aligner.propose("^15.0.0", available)[0] in ("^14.0.0", "^16.2.1")
    new, note = aligner.propose("^16.5.0", available)
    assert new == "^16.2.1" and "même majeure" in note
    assert aligner.propose("^1.0.0", ["2.0.0-rc.1"])[0] is None
    assert aligner.propose("~5.5.4", ["5.7.1", "5.7.2"])[0] == "~5.7.2"
    assert aligner.propose("3.17.5", ["3.18.0"])[0] == "3.18.0"


def _lookup(catalogue):
    def fetch(name):
        if name not in catalogue:
            raise aligner.NotFoundError(name)
        return {"versions": {v: {} for v in catalogue[name]}}

    return fetch


def test_rapport_et_correctifs():
    package = {
        "dependencies": {
            "a": "^1.0.0",
            "b": "^2.0.0",
            "@bokeh/bokehjs": "3.10.2",
            "local": "file:../x",
        },
        "devDependencies": {"absent": "^1.0.0"},
    }
    rows, fixes = aligner.analyse(
        package, _lookup({"a": ["1.4.0"], "b": ["3.1.0"], "@bokeh/bokehjs": ["3.9.0"]})
    )
    etats = {r["name"]: r["state"] for r in rows}
    assert etats["a"].startswith("ok") and etats["local"] == "ignoré"
    assert etats["b"].startswith("A CHANGER") and "MAJEURE" in etats["b"]
    assert etats["absent"].startswith("ABSENT")
    assert fixes["dependencies"] == {"b": "^3.1.0", "@bokeh/bokehjs": "3.9.0"}
    assert any("bokeh==" in w for w in aligner.warnings(package, fixes))


def test_n_ecrase_jamais_le_fichier_source(tmp_path, monkeypatch, capsys):
    source = tmp_path / "package.json"
    source.write_text(json.dumps({"dependencies": {"a": "^1.0.0"}}))
    monkeypatch.setattr(aligner, "make_lookup", lambda *a, **k: _lookup({"a": ["2.0.0"]}))
    assert aligner.main(["--registry", "x", "--package", str(source), "--ecrire", str(source)]) == 2
    assert json.loads(source.read_text()) == {"dependencies": {"a": "^1.0.0"}}
    copie = tmp_path / "interne.json"
    assert aligner.main(["--registry", "x", "--package", str(source), "--ecrire", str(copie)]) == 0
    assert json.loads(copie.read_text())["dependencies"]["a"] == "^2.0.0"
    assert json.loads(source.read_text())["dependencies"]["a"] == "^1.0.0"


def test_interroge_yarn_sans_acces_reseau_propre(tmp_path, monkeypatch):
    appels = []

    class Fait:
        returncode = 0
        stdout = '{"name":"a","versions":["1.0.0","1.2.0"]}'
        stderr = ""

    def faux_run(cmd, **kw):
        appels.append((cmd, kw["cwd"], kw["env"].get("YARN_NPM_REGISTRY_SERVER")))
        return Fait()

    monkeypatch.setattr(aligner.subprocess, "run", faux_run)
    lookup = aligner.make_lookup(tmp_path, "registre-interne", "jlpm")
    assert list(lookup("a")["versions"]) == ["1.0.0", "1.2.0"]
    commande = ["jlpm", "npm", "info", "a", "--json", "-f", "versions"]
    assert appels == [(commande, tmp_path, "registre-interne")]


def test_paquet_inconnu_du_registre(tmp_path, monkeypatch):
    class Fait:
        returncode = 1
        stdout = ""
        stderr = "YN0035: Package not found"

    monkeypatch.setattr(aligner.subprocess, "run", lambda *a, **k: Fait())
    with pytest.raises(aligner.NotFoundError):
        aligner.make_lookup(tmp_path, None)("zzz")
