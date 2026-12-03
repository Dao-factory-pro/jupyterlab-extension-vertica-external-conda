"""Garde-fous sur la feuille de style (EXG-L7-12 : pas de couleur codee en dur)."""

from __future__ import annotations

import pathlib
import re

CSS = pathlib.Path(__file__).resolve().parents[2] / "style" / "base.css"


def test_CA_L7_17_la_mise_en_evidence_n_emploie_que_des_variables_de_theme():
    css = CSS.read_text(encoding="utf-8")
    debut = css.index("Mise en evidence des statistiques")
    bloc = css[debut:]
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", bloc)
    assert not re.search(r"\b(?:rgb|rgba|hsl|hsla)\(", bloc)
    assert "var(--jp-warn-color3)" in bloc and "var(--jp-error-color3)" in bloc


def test_CA_L6_19_la_bascule_ne_peut_pas_etre_ecrasee_par_un_tableau_haut():
    """P-03 : la bascule Apercu / Statistiques garde sa taille (pas de retrecissement flex)."""
    css = CSS.read_text(encoding="utf-8")
    bloc = re.search(r"\.jp-VerticaExplorer-switch \{(.*?)\}", css, re.S)
    assert bloc is not None and re.search(r"flex:\s*0 0 auto", bloc.group(1))


def test_CA_L8_16_le_bouton_executer_utilise_la_couleur_d_accent_du_theme():
    """P-08 : « Executer » est colore par les variables de theme, jamais en dur."""
    css = CSS.read_text(encoding="utf-8")
    blocs = re.findall(r"\.jp-VerticaExplorer-runBtn[^{]*\{(.*?)\}", css, re.S)
    assert blocs and any("var(--jp-brand-color1)" in b for b in blocs)
    for bloc in blocs:
        assert not re.search(r"#[0-9a-fA-F]{3,8}\b|\brgba?\(", bloc)


def test_CA_L7_17_aucune_couleur_codee_en_dur_dans_toute_la_feuille():
    css = CSS.read_text(encoding="utf-8")
    sans_commentaires = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", sans_commentaires)
