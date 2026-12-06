"""Faux connecteur Vertica pour les tests unitaires et API (sans Vertica reel)."""

from __future__ import annotations

import threading
from typing import Any


class FakeCursor:
    def __init__(self, conn: FakeConnection) -> None:
        self.conn = conn
        self.description: list[tuple[str]] = []
        self._rows: list[tuple[Any, ...]] = []

    def execute(self, sql: str, params: Any = None) -> None:
        self.conn.executed.append(sql)
        if self.conn.closed:
            raise OSError("connection closed")
        if sql.startswith("SET SESSION"):
            if self.conn.fail_read_only:
                raise RuntimeError("ROLLBACK: SET SESSION refusé")
            return
        if self.conn.block is not None:
            # Simule une requete longue ; la fermeture de la connexion la libere.
            self.conn.started.set()
            self.conn.block.wait(30)
            if self.conn.closed:
                raise OSError("connection closed during query")
        if self.conn.fail_on and self.conn.fail_on in sql:
            raise RuntimeError('QueryError: Syntax error at or near "boum"')
        if "version()" in sql:
            self.description = [("version",), ("current_database",), ("current_user",)]
            self._rows = [("Vertica Analytic Database v24.1", "testdb", "tester")]
        else:
            self.description = [("n",)]
            self._rows = [(i,) for i in range(self.conn.row_count)]

    def fetchmany(self, size: int) -> list[tuple[Any, ...]]:
        batch, self._rows = self._rows[:size], self._rows[size:]  # le curseur avance (lot 20)
        return batch

    def close(self) -> None:
        pass


class FakeConnection:
    def __init__(
        self,
        *,
        fail_read_only: bool = False,
        row_count: int = 3,
        block: threading.Event | None = None,
        stuck: bool = False,
    ) -> None:
        self.executed: list[str] = []
        self.closed = False
        self.fail_read_only = fail_read_only
        self.row_count = row_count
        self.block = block
        # stuck : close() ne libere PAS la requete en cours (socket bloquee, cas reel).
        self.stuck = stuck
        self.started = threading.Event()
        self.cancel_calls = 0
        self.commits = 0
        self.rollbacks = 0
        self.fail_on: str | None = None

    def cursor(self) -> FakeCursor:
        return FakeCursor(self)

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        self.rollbacks += 1

    def cancel(self) -> None:
        """Comme Connection.cancel() de vertica_python : demande d'annulation."""
        self.cancel_calls += 1

    def close(self) -> None:
        self.closed = True
        if self.block is not None and not self.stuck:
            self.block.set()


class FakeConnector:
    """Connecteur callable ``name -> connexion`` qui garde trace des connexions ouvertes."""

    def __init__(self, names: list[str], **conn_kwargs: Any) -> None:
        self.names = names
        self.conn_kwargs = conn_kwargs
        self.opened: list[FakeConnection] = []
        self.error: Exception | None = None

    def lister(self) -> list[str]:
        return list(self.names)

    def __call__(self, name: str) -> FakeConnection:
        if self.error is not None:
            raise self.error
        conn = FakeConnection(**self.conn_kwargs)
        self.opened.append(conn)
        return conn
