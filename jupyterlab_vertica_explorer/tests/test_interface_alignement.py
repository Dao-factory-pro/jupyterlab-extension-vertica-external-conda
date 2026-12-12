"""Lot 23 : interface alignée sur l'extension SMB (CA-L23-xx)."""

from __future__ import annotations

import json
import pathlib

RACINE = pathlib.Path(__file__).resolve().parents[2]


def test_CA_L23_01_preferences_bilingues():
    """CA-L23-01 : titre « Vertica Explorer », description française et anglaise."""
    schema = json.loads((RACINE / "schema" / "plugin.json").read_text(encoding="utf-8"))
    assert schema["title"] == "Vertica Explorer"
    assert " / " in schema["description"]


def test_CA_L23_02_document_commun_decrit_l_interface():
    """CA-L23-02 : le document commun a sa section « Interface commune »."""
    texte = (RACINE / "docs" / "kerberos-commun.md").read_text(encoding="utf-8")
    assert "## 7. Interface commune" in texte


def test_CA_L24_03_document_commun_sans_consigne_de_terminal():
    """CA-L24-03 : sans ticket, le document commun ne demande pas d'ouvrir un terminal."""
    texte = (RACINE / "docs" / "kerberos-commun.md").read_text(encoding="utf-8")
    assert "dans un terminal" not in texte
    assert "Se connecter" in texte
