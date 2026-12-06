"""Executions longues « en arriere-plan » (lot 18, D-87).

Une requete HTTP gardee ouverte pendant toute une execution est coupee par les proxys qui
ferment les connexions inactives (30 a 60 s). Avec ``async: true``, le POST rend aussitot un
identifiant (202) ; le navigateur interroge ensuite ``GET /executions/<id>`` par de courtes
requetes. Le travail lui-meme est inchange : memes services, memes verrous, meme annulation.

Le registre vit dans la memoire du serveur. Un resultat termine est garde ``ttl`` secondes
(des interrogations repetees restent possibles) puis oublie. Rien n'est ecrit sur disque.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from .errors import ExplorerError
from .i18n import translate
from .secrets_filter import sanitize

LOG = logging.getLogger("jupyterlab_vertica_explorer")

#: Duree de conservation d'un resultat termine (secondes).
JOB_TTL_SECONDS = 600.0
#: Nombre maximal d'executions suivies en meme temps (en cours et conservees).
MAX_JOBS = 200

Render = Callable[[dict[str, Any], str | None], dict[str, Any]]


def _identity(result: dict[str, Any], language: str | None) -> dict[str, Any]:
    return result


@dataclass
class _Job:
    task: asyncio.Task[None] | None = None
    render: Render = _identity
    result: dict[str, Any] | None = None
    error: ExplorerError | None = None
    finished_at: float | None = None


class JobRegistry:
    def __init__(
        self,
        *,
        ttl_seconds: float = JOB_TTL_SECONDS,
        max_jobs: int = MAX_JOBS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._ttl = ttl_seconds
        self._max = max_jobs
        self._clock = clock
        self._jobs: dict[str, _Job] = {}

    # -- vie d'une execution -------------------------------------------------------------
    def start(
        self,
        job_id: str,
        factory: Callable[[], Awaitable[dict[str, Any]]],
        render: Render = _identity,
    ) -> None:
        """Lance ``factory()`` en arriere-plan sous l'identifiant ``job_id``."""
        self._prune()
        known = self._jobs.get(job_id)
        if known is not None:
            raise ExplorerError("INVALID_REQUEST", "Cette exécution existe déjà.", "")
        if len(self._jobs) >= self._max:
            raise ExplorerError("LIMIT_EXCEEDED", "Trop d'exécutions suivies en même temps.", "")
        job = _Job(render=render)
        self._jobs[job_id] = job
        job.task = asyncio.ensure_future(self._run(job, factory))

    async def _run(self, job: _Job, factory: Callable[[], Awaitable[dict[str, Any]]]) -> None:
        try:
            job.result = await factory()
        except ExplorerError as exc:
            job.error = exc
        except asyncio.CancelledError:
            job.error = ExplorerError("CANCELLED", "Exécution annulée.", "")
        except Exception as exc:
            LOG.warning("Execution en arriere-plan en echec : %s", type(exc).__name__)
            job.error = ExplorerError(
                "INTERNAL",
                "Erreur lors de l'exécution de la requête.",
                sanitize(f"{type(exc).__name__}: {exc}"),
            )
        finally:
            job.finished_at = self._clock()

    def get(self, job_id: str, language: str | None) -> dict[str, Any] | None:
        """Etat de l'execution (``None`` si inconnue ou oubliee), message traduit."""
        self._prune()
        job = self._jobs.get(job_id)
        if job is None:
            return None
        if job.finished_at is None:
            return {"status": "running"}
        if job.error is not None:
            body = job.error.to_dict()
            body["message"] = translate(body["message"], language)
            return {"status": "error", "error": body}
        return {"status": "done", "result": job.render(job.result or {}, language)}

    def running(self) -> int:
        return sum(1 for j in self._jobs.values() if j.finished_at is None)

    # -- entretien -----------------------------------------------------------------------
    def _prune(self) -> None:
        now = self._clock()
        for key in [
            k
            for k, j in self._jobs.items()
            if j.finished_at is not None and now - j.finished_at >= self._ttl
        ]:
            del self._jobs[key]
