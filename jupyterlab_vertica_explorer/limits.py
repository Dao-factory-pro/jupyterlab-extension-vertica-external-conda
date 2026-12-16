"""Plafonds appliques cote serveur (le navigateur ne peut pas les contourner).

Valeurs par defaut alignees sur ``schema/plugin.json`` ; modifiables par variables d'environnement
du serveur Jupyter (par exemple ``VEXP_PREVIEW_MAX_ROWS=5000``).
"""

from __future__ import annotations

import os
from dataclasses import dataclass


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "")
    try:
        value = int(raw)
    except ValueError:
        return default
    return value if value >= 1 else default


@dataclass(frozen=True)
class Limits:
    #: Lignes d'un apercu quand la requete n'en precise pas (`previewDefaultRows`).
    preview_default_rows: int = 1000
    #: Plafond de lignes d'un apercu (`previewMaxRows` cote interface).
    preview_max_rows: int = 100_000
    #: Timeout par defaut des requetes de donnees (`queryTimeoutSeconds`).
    default_timeout_seconds: int = 1800
    #: Echantillon des statistiques (`statsSampleRows`) et son plafond (`statsMaxSampleRows`).
    stats_sample_rows: int = 10_000
    stats_max_sample_rows: int = 10_000_000
    #: Timeout par defaut des statistiques (plus long que l'apercu).
    stats_default_timeout_seconds: int = 120
    #: Timeout maximal qu'un client peut demander.
    max_timeout_seconds: int = 1800
    #: Editeur SQL (lot 8) : lignes par defaut, plafond, et modifications autorisees (EXG-L8-04/05).
    sql_default_rows: int = 1000
    sql_max_rows: int = 100_000
    sql_allow_write: bool = True
    #: Chargement d'un fichier local dans Vertica (lot 31) : taille maximale du fichier (octets).
    load_max_bytes: int = 100 * 1024 * 1024

    @classmethod
    def from_env(cls) -> Limits:
        return cls(
            preview_default_rows=_env_int("VEXP_PREVIEW_DEFAULT_ROWS", 1000),
            preview_max_rows=_env_int("VEXP_PREVIEW_MAX_ROWS", 100_000),
            default_timeout_seconds=_env_int("VEXP_QUERY_TIMEOUT_SECONDS", 1800),
            stats_sample_rows=_env_int("VEXP_STATS_SAMPLE_ROWS", 10_000),
            stats_max_sample_rows=_env_int("VEXP_STATS_MAX_SAMPLE_ROWS", 10_000_000),
            stats_default_timeout_seconds=_env_int("VEXP_STATS_TIMEOUT_SECONDS", 120),
            max_timeout_seconds=_env_int("VEXP_MAX_QUERY_TIMEOUT_SECONDS", 1800),
            sql_default_rows=_env_int("VEXP_SQL_DEFAULT_ROWS", 1000),
            sql_max_rows=_env_int("VEXP_SQL_MAX_ROWS", 100_000),
            load_max_bytes=_env_int("VEXP_LOAD_MAX_BYTES", 100 * 1024 * 1024),
            sql_allow_write=os.environ.get("VEXP_SQL_ALLOW_WRITE", "1").strip().lower()
            not in ("0", "false", "no", "non", "off"),
        )
