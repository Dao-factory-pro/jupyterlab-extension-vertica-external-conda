"""CA-L10-04 : le repérage des zones cliquables n'emploie que les variables du thème (lot 10)."""

import re
from pathlib import Path

CSS_PATH = Path(__file__).resolve().parent.parent / "style" / "base.css"
CSS = CSS_PATH.read_text(encoding="utf-8")


def rule(selector: str) -> str:
    match = re.search(re.escape(selector) + r"\s*\{([^}]*)\}", CSS)
    assert match, f"règle absente : {selector}"
    return match.group(1)


def test_aucune_couleur_en_dur():
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", CSS)
    assert not re.search(r"\b(rgba?|hsla?)\(", CSS)


def test_survol_teinte_translucide_du_theme():
    assert "color-mix(in srgb, var(--jp-brand-color1)" in rule(":root")


def test_boutons_reconnaissables_sans_survol():
    body = rule(".jp-VerticaExplorer-btn")
    assert "border: var(--jp-border-width) solid var(--jp-border-color1)" in body
    assert "background: var(--jp-layout-color1)" in body
    assert "cursor: pointer" in body
    assert "var(--jp-brand-color1)" in rule(".jp-VerticaExplorer-btn:hover:not(:disabled)")
    assert "transparent" in rule(".jp-VerticaExplorer-toolbar .jp-VerticaExplorer-btn:not(:hover)")


def test_survol_et_indicateur_des_elements_cliquables():
    for cls in ("result", "historyItem"):
        assert "var(--vexp-hover-bg)" in rule(f".jp-VerticaExplorer-{cls}:hover")
        assert "cursor: pointer" in rule(f".jp-VerticaExplorer-{cls}")
    assert "\\203A" in CSS
    assert "var(--vexp-hover-bg)" in rule(".jp-VerticaExplorer-row:hover:not(.jp-mod-selected)")
    assert "cursor: pointer" in rule(".jp-VerticaExplorer-row")
    switch = ".jp-VerticaExplorer-switchBtn:hover:not(.jp-mod-active)"
    assert "var(--vexp-hover-bg)" in rule(switch)


def test_focus_clavier_conserve():
    for selector in (
        ".jp-VerticaExplorer-btn:focus-visible",
        ".jp-VerticaExplorer-row:focus-visible",
        ".jp-VerticaExplorer-historyItem:focus-visible",
        ".jp-VerticaExplorer-switchBtn:focus-visible",
    ):
        assert "outline" in rule(selector)


def test_refonte_aucune_couleur_en_dur():
    """La couche de refonte n'emploie que des variables du thème."""
    refonte = (CSS_PATH.parent / "refonte.css").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", refonte)
    assert not re.search(r"\b(rgba?|hsla?)\(", refonte)
    assert "color-mix(in srgb, var(--jp-brand-color1)" in refonte
