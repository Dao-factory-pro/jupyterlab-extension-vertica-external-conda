"""Modele d'erreur commun (docs/01-architecture.md, section "Modele d'erreur")."""

from __future__ import annotations

import json
from dataclasses import dataclass

# code -> statut HTTP
HTTP_STATUS: dict[str, int] = {
    "CONNECTION_NOT_FOUND": 404,
    "AUTH_FAILED": 401,
    "AUTH_REFUSED": 401,
    "AUTH_UNAVAILABLE": 424,
    "CONNECTION_FAILED": 502,
    "OBJECT_NOT_FOUND": 404,
    "INVALID_REQUEST": 400,
    "LIMIT_EXCEEDED": 400,
    "CONFIRMATION_REQUIRED": 409,
    "QUERY_FAILED": 400,
    "TIMEOUT": 408,
    "CANCELLED": 499,
    "INTERNAL": 500,
}


@dataclass
class ExplorerError(Exception):
    """Erreur applicative serialisable en JSON.

    ``detail`` est technique mais ne doit jamais contenir de secret (RT-03, RT-04).
    """

    code: str
    message: str
    detail: str = ""

    def __post_init__(self) -> None:
        if self.code not in HTTP_STATUS:
            raise ValueError(f"Code d'erreur inconnu : {self.code}")
        Exception.__init__(self, self.message)

    @property
    def status(self) -> int:
        return HTTP_STATUS[self.code]

    def to_dict(self) -> dict[str, str]:
        return {"code": self.code, "message": self.message, "detail": self.detail}

    def to_json(self) -> str:
        return json.dumps(self.to_dict())
