"""Garde-fou : le code livre ne contacte aucune machine externe (AGENTS.md).

Verifie le code suivi par git du paquet, de ``tools/`` (scripts lances sur les postes) et de
``src/`` : URL http(s) litterales, modules reseau Python, appels reseau du navigateur,
telechargements (``pip download``). Seules les exceptions listees ci-dessous sont tolerees ;
chacune est documentee. Ce garde-fou ne remplace pas un controle reseau du poste :
voir docs/securite-reseau.md.
"""

from __future__ import annotations

import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
ZONES = ("jupyterlab_vertica_explorer/", "tools/", "src/")

# Textes qui contiennent une URL sans la contacter.
URL_OK = {
    "http://www.w3.org/2000/svg": "espace de noms SVG (src/icon.ts), aucune requete",
    "https://pip.pypa.io": "commentaire d'aide (jupyterlab_vertica_explorer/__init__.py)",
}
URL = re.compile(r"https?://[^\s\"'`)>\]]+")

MODULES_RESEAU = re.compile(
    r"^\s*(import|from)\s+(urllib\.request|urllib3|http\.client|requests|httpx|aiohttp|"
    r"ftplib|smtplib|socket|ssl|telnetlib|xmlrpc)\b",
    re.M,
)
NAVIGATEUR = re.compile(
    r"(?<![\w.$])fetch\(|XMLHttpRequest|new WebSocket\(|new EventSource\(|sendBeacon\("
)
TELECHARGEMENT = re.compile(r"\"download\"")

# Exceptions connues, par fichier : outils de construction executes hors poste, non livres dans le
# paquet de l'extension (voir docs/securite-reseau.md). Ne pas elargir sans decision documentee.
EXCEPTIONS: dict[str, list[re.Pattern[str]]] = {
    "tools/build_fat_wheel.py": [
        TELECHARGEMENT
    ],  # outil de construction : pip download, hors poste
}


def _fichiers() -> list[pathlib.Path]:
    sortie = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True
    ).stdout.decode()
    chemins = [
        n
        for n in sortie.split("\0")
        if n.startswith(ZONES) and "/tests/" not in n and "__tests__" not in n
    ]
    return [ROOT / n for n in chemins if n.endswith((".py", ".ts", ".tsx", ".js", ".mjs"))]


def test_aucun_reseau_dans_le_code_livre():
    problemes: list[str] = []
    for path in _fichiers():
        rel = str(path.relative_to(ROOT))
        texte = path.read_text(encoding="utf-8")
        for match in URL.finditer(texte):
            url = match.group(0)
            if not any(url.startswith(ok) for ok in URL_OK):
                problemes.append(f"{rel} : URL externe « {url[:60]} »")
        for libelle, motif in (("module reseau", MODULES_RESEAU), ("appel navigateur", NAVIGATEUR)):
            for match in motif.finditer(texte):
                problemes.append(f"{rel} : {libelle} « {match.group(0).strip()} »")
        for motif in EXCEPTIONS.get(rel, []):
            texte = motif.sub("", texte)
        if rel.startswith("tools/") and TELECHARGEMENT.search(texte):
            problemes.append(f"{rel} : telechargement « download » sans exception")
    assert not problemes, "Acces reseau dans le code livre :\n" + "\n".join(problemes[:20])
