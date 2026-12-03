"""Garde-fou : aucun secret ni donnee personnelle dans les fichiers suivis par git (AGENTS.md).

Motifs : jetons GitHub/cloud, cles privees, URL avec identifiants, mot de passe ou jeton litteral,
adresses e-mail reelles. Les valeurs fictives des tests s'ecrivent de facon a ne pas correspondre.
"""

from __future__ import annotations

import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]

PATTERNS = {
    "jeton": re.compile(
        r"(ghp_|gho_|ghs_|ghu_|github_pat_)[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}"
    ),
    "cle privee": re.compile(r"-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)"),
    "url a identifiants": re.compile(r"[a-z]+://[^/\s:@]+:[^/\s@]+@"),
    "secret litteral": re.compile(
        r"(password|passwd|pwd|secret|token|api[_-]?key)[\"']?\s*[:=]\s*[\"'][^\"'${\s][^\"']{3,}[\"']",
        re.I,
    ),
}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
EMAIL_OK = {"noreply@example.invalid"}
SKIP = {"yarn.lock", "package-lock.json"}
SKIP_SUFFIX = {".png", ".jpg", ".ico", ".svg"}


def _tracked() -> list[pathlib.Path]:
    out = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True
    ).stdout.decode()
    return [
        ROOT / name
        for name in out.split("\0")
        if name
        and pathlib.PurePath(name).name not in SKIP
        and pathlib.PurePath(name).suffix not in SKIP_SUFFIX
    ]


def test_aucun_secret_dans_les_fichiers_suivis():
    problemes: list[str] = []
    for path in _tracked():
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        rel = path.relative_to(ROOT)
        for label, pattern in PATTERNS.items():
            for match in pattern.finditer(text):
                problemes.append(f"{rel} : {label} « {match.group(0)[:40]} »")
        for match in EMAIL.finditer(text):
            domaine = match.group(0).split("@", 1)[1]
            if match.group(0) not in EMAIL_OK and domaine != domaine.upper():  # principal Kerberos
                problemes.append(f"{rel} : e-mail « {match.group(0)} »")
    assert not problemes, "Donnees sensibles possibles :\n" + "\n".join(problemes[:20])


def test_gitignore_protege_les_secrets_usuels():
    lignes = (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    for motif in (".env", "*.pem", "*.key", "connections.verticapy", ".vertica/"):
        assert motif in lignes, f"{motif} absent de .gitignore"
