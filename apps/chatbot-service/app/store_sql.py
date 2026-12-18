from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC
from typing import Any, TypeVar

from app.store import Content, StoredMessage, decode_content, encode_content

T = TypeVar("T")


class SqlSessionStore:
    def __init__(self, connection_string: str) -> None:
        self._connection_string = connection_string

    @contextmanager
    def _transaction(self) -> Iterator[Any]:
        import pyodbc

        conn = pyodbc.connect(self._connection_string, autocommit=False, timeout=5)
        try:
            cursor = conn.cursor()
            yield cursor
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    async def _run(self, fn: Callable[[], T]) -> T:
        return await asyncio.to_thread(fn)

    async def ping(self) -> None:
        def query() -> None:
            with self._transaction() as cursor:
                cursor.execute("SELECT 1")

        await self._run(query)

    async def create_session(self, member_id: int) -> str:
        def query() -> str:
            with self._transaction() as cursor:
                cursor.execute(
                    "INSERT INTO dbo.chat_sessions (member_id) "
                    "OUTPUT INSERTED.session_id VALUES (?)",
                    member_id,
                )
                return str(cursor.fetchone()[0])

        return await self._run(query)

    async def is_owned(self, session_id: str, member_id: int) -> bool:
        def query() -> bool:
            with self._transaction() as cursor:
                cursor.execute(
                    "SELECT 1 FROM dbo.chat_sessions WHERE session_id = ? AND member_id = ?",
                    session_id,
                    member_id,
                )
                return cursor.fetchone() is not None

        return await self._run(query)

    async def recent_messages(self, session_id: str, limit: int) -> list[StoredMessage]:
        def query() -> list[StoredMessage]:
            with self._transaction() as cursor:
                cursor.execute(
                    "SELECT TOP (?) role, content, created_at FROM dbo.chat_messages "
                    "WHERE session_id = ? ORDER BY message_id DESC",
                    limit,
                    session_id,
                )
                rows = cursor.fetchall()
            return [_to_stored(row) for row in reversed(rows)]

        return await self._run(query)

    async def all_messages(self, session_id: str) -> list[StoredMessage]:
        def query() -> list[StoredMessage]:
            with self._transaction() as cursor:
                cursor.execute(
                    "SELECT role, content, created_at FROM dbo.chat_messages "
                    "WHERE session_id = ? ORDER BY message_id",
                    session_id,
                )
                rows = cursor.fetchall()
            return [_to_stored(row) for row in rows]

        return await self._run(query)

    async def append(self, session_id: str, messages: list[tuple[str, Content]]) -> None:
        rows = [(session_id, role, encode_content(content)) for role, content in messages]

        def query() -> None:
            with self._transaction() as cursor:
                cursor.executemany(
                    "INSERT INTO dbo.chat_messages (session_id, role, content) VALUES (?, ?, ?)",
                    rows,
                )
                cursor.execute(
                    "UPDATE dbo.chat_sessions SET updated_at = SYSUTCDATETIME() "
                    "WHERE session_id = ?",
                    session_id,
                )

        await self._run(query)

    async def delete(self, session_id: str, member_id: int) -> bool:
        def query() -> bool:
            with self._transaction() as cursor:
                cursor.execute(
                    "DELETE FROM dbo.chat_sessions WHERE session_id = ? AND member_id = ?",
                    session_id,
                    member_id,
                )
                return cursor.rowcount > 0

        return await self._run(query)


def _to_stored(row: Any) -> StoredMessage:
    role, raw, created_at = row
    return StoredMessage(
        role=role,
        content=decode_content(raw),
        created_at=created_at.replace(tzinfo=UTC),
    )
