"""Traduction des messages du serveur (CA-L0-11 et CA-L0-12, EXG-L0-09 et EXG-L0-10)."""

from __future__ import annotations

import ast
import json
import pathlib

import pytest
from tornado.httpclient import HTTPClientError

from jupyterlab_vertica_explorer import handlers
from jupyterlab_vertica_explorer.i18n import LANGUAGE_HEADER, has_translation, translate

from .fakes import FakeConnector
from .test_catalog import make_catalog

PACKAGE = pathlib.Path(__file__).resolve().parents[1]


def _error_messages() -> list[tuple[str, str]]:
    """Messages litteraux de tous les ``ExplorerError(...)`` du code (placeholders -> valeur)."""
    found: list[tuple[str, str]] = []
    for path in sorted(PACKAGE.glob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            is_call = isinstance(node, ast.Call) and getattr(node.func, "id", "") == "ExplorerError"
            if not is_call or len(node.args) < 2:  # type: ignore[attr-defined]
                continue
            message = node.args[1]  # type: ignore[attr-defined]
            if isinstance(message, ast.Constant) and isinstance(message.value, str):
                found.append((path.name, message.value))
            elif isinstance(message, ast.JoinedStr):
                parts = [
                    v.value
                    if isinstance(v, ast.Constant)
                    else ("Objet" if getattr(v.value, "id", "") == "what" else "12")  # type: ignore[attr-defined]
                    for v in message.values
                ]
                found.append((path.name, "".join(parts)))
    return found


def test_CA_L0_12_chaque_message_d_erreur_du_code_a_une_traduction():
    messages = _error_messages()
    assert len(messages) > 50  # le balayage trouve bien les erreurs du code
    missing = sorted({(f, m) for f, m in messages if not has_translation(m)})
    assert missing == [], f"messages sans traduction anglaise : {missing}"


def test_CA_L0_12_les_messages_traduits_ne_gardent_pas_de_francais():
    accents = set("éèêàçùôîâû«»")
    for _, message in _error_messages():
        english = translate(message, "en")
        assert not accents & set(english), (message, english)


def test_CA_L0_11_traduction_et_valeurs_conservees():
    assert translate("Connexion inconnue : prod", "en") == "Unknown connection: prod"
    assert translate("Schéma introuvable : ventes", "en") == "Schema not found: ventes"
    assert translate("Objet introuvable : s.t", "en") == "Object not found: s.t"
    assert (
        translate("Aperçu limité à 1000 lignes (demandé : 5000).", "en")
        == "Preview limited to 1000 rows (requested: 5000)."
    )
    assert translate("2 ligne(s) affectée(s).", "en") == "2 row(s) affected."
    # Sans langue anglaise, ou sans traduction connue : le message reste inchange.
    assert translate("Connexion inconnue : prod", None) == "Connexion inconnue : prod"
    assert translate("Connexion inconnue : prod", "fr") == "Connexion inconnue : prod"
    assert translate("Syntax error at or near x", "en") == "Syntax error at or near x"


@pytest.fixture
def api(jp_web_app):
    cat, _ = make_catalog(lambda sql, p: [])
    state = handlers.ExplorerState(manager=None)
    state.catalog = cat
    connector = FakeConnector(["c"])
    state.manager.lister = connector.lister  # type: ignore[assignment]
    handlers.setup_route_handlers(jp_web_app, state)


async def _error(jp_fetch, headers):
    with pytest.raises(HTTPClientError) as exc:
        await jp_fetch(
            "vertica-explorer",
            "api",
            "sql",
            "run",
            method="POST",
            headers=headers,
            body=json.dumps({"connection": "c", "sql": "SELECT 1; SELECT 2"}),
        )
    return json.loads(exc.value.response.body)


async def test_CA_L0_11_l_api_repond_dans_la_langue_demandee(jp_fetch, api):
    fr = await _error(jp_fetch, {})
    assert fr["code"] == "INVALID_REQUEST" and "Une seule requête à la fois" in fr["message"]
    en = await _error(jp_fetch, {LANGUAGE_HEADER: "en"})
    assert en["code"] == "INVALID_REQUEST"
    assert en["message"].startswith("One query at a time")
    assert en["detail"] == fr["detail"]  # le detail technique n'est jamais traduit
    still_fr = await _error(jp_fetch, {LANGUAGE_HEADER: "fr"})
    assert still_fr["message"] == fr["message"]


def test_D138_allemand_espagnol_italien_retombent_sur_l_anglais():
    message = "Instruction exécutée."
    for language in ("de", "es", "it"):
        assert translate(message, language) == "Statement executed."
    assert translate(message, "fr") == message
    assert translate(message, None) == message
