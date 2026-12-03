"""Tests unitaires de tools/check_traceability.py (lot 0)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import check_traceability as ct

FICHE = """# Lot 9 — Exemple

- **Statut** : {statut}

## Critères d'acceptation

- **CA-L9-01** — premier critère
- **CA-L9-02** — second critère
"""


def _depot(tmp_path: Path, statut: str, test_body: str) -> Path:
    (tmp_path / "specs").mkdir()
    (tmp_path / "specs" / "lot-09-exemple.md").write_text(
        FICHE.format(statut=statut), encoding="utf-8"
    )
    (tmp_path / "pkg" / "tests").mkdir(parents=True)
    (tmp_path / "pkg" / "tests" / "test_x.py").write_text(test_body, encoding="utf-8")
    return tmp_path


def test_CA_L0_07_echoue_si_un_ca_n_a_pas_de_test(tmp_path, capsys):
    """CA-L0-07 : un CA d'un lot terminé sans test fait échouer le script."""
    racine = _depot(tmp_path, "terminé", "def test_CA_L9_01_ok():\n    pass\n")
    assert ct.main([str(racine)]) == 1
    assert "CA-L9-02" in capsys.readouterr().out


def test_CA_L0_07_reussit_si_tout_est_couvert(tmp_path):
    """CA-L0-07 : tous les CA couverts (nom de test ou docstring) -> succès."""
    corps = 'def test_CA_L9_01_ok():\n    pass\n\ndef test_b():\n    """CA-L9-02"""\n'
    assert ct.main([str(_depot(tmp_path, "terminé", corps))]) == 0


def test_CA_L0_07_ignore_les_lots_non_termines(tmp_path):
    """CA-L0-07 : un lot « à faire » n'est pas contrôlé."""
    assert ct.main([str(_depot(tmp_path, "à faire", "pass\n"))]) == 0


def test_CA_L0_07_erreur_sans_dossier_specs(tmp_path):
    assert ct.main([str(tmp_path)]) == 2
