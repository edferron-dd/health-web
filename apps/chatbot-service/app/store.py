from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

Content = str | list[dict[str, Any]]


@dataclass(frozen=True)
class StoredMessage:
    role: str
    content: Content
    created_at: datetime


def encode_content(content: Content) -> str:
    return json.dumps(content, separators=(",", ":"))


def decode_content(raw: str) -> Content:
    value = json.loads(raw)
    return value


def text_of(content: Content) -> str | None:
    if isinstance(content, str):
        return content
    parts = [block["text"] for block in content if block.get("type") == "text"]
    return "".join(parts) if parts else None


def is_plain_user_turn(message: StoredMessage) -> bool:
    return message.role == "user" and isinstance(message.content, str)


def select_history(messages: list[StoredMessage], limit: int) -> list[StoredMessage]:
    window = messages[-limit:]
    for index, message in enumerate(window):
        if is_plain_user_turn(message):
            return window[index:]
    return []


class SessionStore(Protocol):
    async def ping(self) -> None: ...

    async def create_session(self, member_id: int) -> str: ...

    async def is_owned(self, session_id: str, member_id: int) -> bool: ...

    async def recent_messages(self, session_id: str, limit: int) -> list[StoredMessage]: ...

    async def all_messages(self, session_id: str) -> list[StoredMessage]: ...

    async def append(self, session_id: str, messages: list[tuple[str, Content]]) -> None: ...

    async def delete(self, session_id: str, member_id: int) -> bool: ...


@dataclass
class _MemorySession:
    member_id: int
    messages: list[tuple[str, str, datetime]]


class MemorySessionStore:
    def __init__(self) -> None:
        self._sessions: dict[str, _MemorySession] = {}

    async def ping(self) -> None:
        return None

    async def create_session(self, member_id: int) -> str:
        session_id = str(uuid.uuid4())
        self._sessions[session_id] = _MemorySession(member_id=member_id, messages=[])
        return session_id

    async def is_owned(self, session_id: str, member_id: int) -> bool:
        session = self._sessions.get(session_id)
        return session is not None and session.member_id == member_id

    async def recent_messages(self, session_id: str, limit: int) -> list[StoredMessage]:
        session = self._sessions[session_id]
        return [_to_stored(row) for row in session.messages[-limit:]]

    async def all_messages(self, session_id: str) -> list[StoredMessage]:
        session = self._sessions[session_id]
        return [_to_stored(row) for row in session.messages]

    async def append(self, session_id: str, messages: list[tuple[str, Content]]) -> None:
        session = self._sessions[session_id]
        now = datetime.now(UTC)
        session.messages.extend((role, encode_content(content), now) for role, content in messages)

    async def delete(self, session_id: str, member_id: int) -> bool:
        if not await self.is_owned(session_id, member_id):
            return False
        del self._sessions[session_id]
        return True


def _to_stored(row: tuple[str, str, datetime]) -> StoredMessage:
    role, raw, created_at = row
    return StoredMessage(role=role, content=decode_content(raw), created_at=created_at)
