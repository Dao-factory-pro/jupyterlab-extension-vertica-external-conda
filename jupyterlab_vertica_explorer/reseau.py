"""Blocage des connexions sortantes vers Internet dans le processus serveur (exigence reseau).

Un hook d'audit Python (PEP 578) refuse tout ``socket.connect`` vers une adresse IP publique.
Autorises : boucle locale, adresses privees (RFC 1918, ULA), liens locaux, sockets Unix.
Limites (voir docs/securite-reseau.md) : seul le processus du serveur JupyterLab est couvert
(pas les noyaux ni les autres processus) ; la resolution DNS n'est pas filtree ; le hook ne
peut pas etre retire une fois installe dans le processus.
"""

from __future__ import annotations

import ipaddress
import sys
from typing import Any

_installe = False


def adresse_autorisee(adresse: Any) -> bool:
    """Vrai si ``adresse`` (format ``socket.connect``) ne sort pas vers Internet."""
    if not isinstance(adresse, tuple) or not adresse:
        return True  # socket Unix : chemin local
    hote = str(adresse[0])
    try:
        ip = ipaddress.ip_address(hote.split("%", 1)[0])
    except ValueError:
        return False  # nom non resolu : on refuse plutot que de laisser partir la requete
    if ip.is_unspecified:
        return True
    return ip.is_loopback or ip.is_private or ip.is_link_local


def _surveillance(evenement: str, arguments: tuple[Any, ...]) -> None:
    if evenement not in ("socket.connect",):
        return
    adresse = arguments[1] if len(arguments) > 1 else None
    if not adresse_autorisee(adresse):
        hote = adresse[0] if isinstance(adresse, tuple) and adresse else adresse
        raise PermissionError(f"Connexion vers Internet bloquée par l'extension Vertica : {hote}")


def installer() -> None:
    """Installe le blocage (une seule fois par processus)."""
    global _installe
    if not _installe:
        sys.addaudithook(_surveillance)
        _installe = True
