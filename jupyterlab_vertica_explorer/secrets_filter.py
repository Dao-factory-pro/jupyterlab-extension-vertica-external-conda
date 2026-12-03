"""Filtrage des chaines pouvant contenir un secret (RT-03, RT-04, EXG-L1-10)."""

from __future__ import annotations

import re

_PATTERNS = [
    # cle=valeur / cle: valeur pour les noms usuels de secrets
    (
        re.compile(
            r"(?i)\b(password|passwd|pwd|token|secret|ticket|access_token|refresh_token"
            r"|oauth\w*|kerberos\w*)\b(\s*[=:]\s*)(\"[^\"]*\"|'[^']*'|\S+)"
        ),
        r"\1\2***",
    ),
    # utilisateur:motdepasse@hote dans une URL
    (re.compile(r"(?i)\b([a-z][a-z0-9+.-]*://)[^/\s:@]+:[^/\s@]+@"), r"\1***@"),
    # en-tetes Authorization
    (re.compile(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}"), r"\1 ***"),
]


def sanitize(text: str) -> str:
    """Masque mots de passe, jetons et identifiants embarques dans ``text``."""
    for pattern, repl in _PATTERNS:
        text = pattern.sub(repl, text)
    return text
