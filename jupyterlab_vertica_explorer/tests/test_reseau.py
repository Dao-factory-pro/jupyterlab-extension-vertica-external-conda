"""Blocage des connexions sortantes vers Internet (exigence reseau, docs/securite-reseau.md)."""

from __future__ import annotations

import subprocess
import sys

import pytest

from jupyterlab_vertica_explorer import reseau


@pytest.mark.parametrize(
    ("adresse", "attendu"),
    [
        (("127.0.0.1", 5433), True),
        (("::1", 5433, 0, 0), True),
        (("10.20.30.40", 5433), True),
        (("192.168.1.7", 5433), True),
        (("172.16.0.9", 5433), True),
        (("169.254.1.1", 80), True),
        (("0.0.0.0", 80), True),
        ("/run/vertica.sock", True),
        (("8.8.8.8", 53), False),
        (("2001:4860:4860::8888", 53, 0, 0), False),
        (("vertica.exemple.fr", 5433), False),
    ],
)
def test_adresses_autorisees(adresse, attendu):
    assert reseau.adresse_autorisee(adresse) is attendu

    """Processus neuf : le hook refuse 8.8.8.8 sans rien envoyer, la locale reste ouverte."""
    code = """
import socket
from jupyterlab_vertica_explorer import reseau
reseau.installer()
srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)
cli = socket.socket(); cli.connect(srv.getsockname()); print("LOCAL OK")
try:
    socket.socket().connect(("8.8.8.8", 53))
    print("FUITE")
except PermissionError as exc:
    print("BLOQUE", exc)
"""
    resultat = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, timeout=30, check=True
    )
    sortie = resultat.stdout
    assert "LOCAL OK" in sortie
    assert "BLOQUE" in sortie and "8.8.8.8" in sortie
    assert "FUITE" not in sortie
