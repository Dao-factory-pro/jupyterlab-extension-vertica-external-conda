"""Tests du socle (lot 0) : declaration de l'extension et chaine de controle."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import jupyterlab_vertica_explorer as pkg

ROOT = Path(__file__).resolve().parents[2]


def test_CA_L0_01_extension_declaree():
    """CA-L0-01 : l'extension se declare aupres de JupyterLab et du serveur Jupyter."""
    assert pkg._jupyter_server_extension_points() == [{"module": "jupyterlab_vertica_explorer"}]
    paths = pkg._jupyter_labextension_paths()
    assert paths == [{"src": "labextension", "dest": "jupyterlab-vertica-explorer"}]
    conf = json.loads(
        (ROOT / "jupyter-config/server-config/jupyterlab_vertica_explorer.json").read_text()
    )
    assert conf["ServerApp"]["jpserver_extensions"] == {"jupyterlab_vertica_explorer": True}


def _ruff(*args: str) -> subprocess.CompletedProcess[str]:
    # Conda : ruff est un exécutable, pas un module ; repli sur `python -m ruff`.
    exe = shutil.which("ruff")
    commande = [exe] if exe else [sys.executable, "-m", "ruff"]
    return subprocess.run([*commande, *args], capture_output=True, text=True, cwd=ROOT)


def test_CA_L0_06_commande_de_controle_documentee():
    """CA-L0-06 : `make check` / `jlpm check` existent et lancent lint, typage, tests."""
    scripts = json.loads((ROOT / "package.json").read_text())["scripts"]
    for outil in ("lint:check", "ruff check", "mypy", "pytest", "jlpm test"):
        assert outil in scripts["check"]
    assert "check:\n\tjlpm check" in (ROOT / "Makefile").read_text()


def test_CA_L0_06_ruff_echoue_sur_violation_et_reussit_sur_le_depot(tmp_path):
    """CA-L0-06 : ruff echoue si une regle est violee, reussit sur le depot livre."""
    mauvais = tmp_path / "mauvais.py"
    mauvais.write_text("import os\n")
    assert _ruff("check", "--config", str(ROOT / "pyproject.toml"), str(mauvais)).returncode != 0
    assert _ruff("check", ".").returncode == 0
