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
