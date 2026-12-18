from __future__ import annotations

import copy
import json
import os
import time
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

os.environ["MOCK_LLM"] = "true"
os.environ["MOCK_APIS"] = "true"
os.environ["SESSION_STORE"] = "memory"
os.environ["JWT_SIGNING_KEY"] = "test-signing-key-0123456789abcdef0123"

from app import observability  # noqa: E402
from app.chat import ChatDeps  # noqa: E402
from app.config import Settings  # noqa: E402
from app.container import Container  # noqa: E402
from app.llm import LLMEvent, LLMResult, TextDelta  # noqa: E402
from app.main import create_app  # noqa: E402
from app.mock_llm import MockLLM  # noqa: E402
from app.store import MemorySessionStore  # noqa: E402
from app.upstream import MockUpstream, UpstreamError  # noqa: E402

KEY = os.environ["JWT_SIGNING_KEY"]


def make_settings(**overrides: str) -> Settings:
    env = {
        "MOCK_LLM": "true",
        "MOCK_APIS": "true",
        "SESSION_STORE": "memory",
        "JWT_SIGNING_KEY": KEY,
    }
    env.update(overrides)
    return Settings.from_env(env)


def make_token(
    member_id: int = 1,
    *,
    key: str = KEY,
    issuer: str = "healthweb-demo",
    audience: str = "healthweb-demo",
    expires_in: int = 600,
    include_sub: bool = True,
) -> str:
    now = int(time.time())
    claims: dict[str, Any] = {
        "email": "demo.member@example.com",
        "name": "Alex Rivera",
        "iat": now,
        "exp": now + expires_in,
        "iss": issuer,
        "aud": audience,
    }
    if include_sub:
        claims["sub"] = str(member_id)
    return jwt.encode(claims, key, algorithm="HS256")


def auth(member_id: int = 1) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(member_id)}"}


class RecordingUpstream(MockUpstream):
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.fail_with: UpstreamError | None = None

    async def request(
        self,
        service: str,
        method: str,
        path: str,
        token: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
    ) -> Any:
        self.calls.append(
            {"service": service, "method": method, "path": path, "token": token, "params": params}
        )
        if self.fail_with is not None:
            raise self.fail_with
        return await super().request(
            service, method, path, token, params=params, json_body=json_body
        )


@dataclass
class ScriptedLLM:
    turns: list[list[LLMEvent]]
    model: str = "scripted-model"
    calls: list[dict[str, Any]] = field(default_factory=list)
    finished: bool = False

    async def stream_turn(
        self,
        *,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> AsyncIterator[LLMEvent]:
        self.calls.append({"system": system, "messages": copy.deepcopy(messages), "tools": tools})
        if not self.turns:
            raise AssertionError("ScriptedLLM ran out of scripted turns")
        self.finished = False
        for event in self.turns.pop(0):
            yield event
        self.finished = True


class FailingLLM:
    model = "failing"

    def __init__(self, error: Exception) -> None:
        self._error = error

    async def stream_turn(
        self,
        *,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> AsyncIterator[LLMEvent]:
        raise self._error
        yield  # pragma: no cover


def tool_turn(name: str, tool_input: dict[str, Any], tool_id: str = "toolu_1") -> LLMResult:
    return LLMResult(
        content=[{"type": "tool_use", "id": tool_id, "name": name, "input": tool_input}],
        stop_reason="tool_use",
        input_tokens=10,
        output_tokens=5,
    )


def text_turn(*pieces: str, stop_reason: str = "end_turn") -> list[LLMEvent]:
    events: list[LLMEvent] = [TextDelta(piece) for piece in pieces]
    events.append(
        LLMResult(
            content=[{"type": "text", "text": "".join(pieces)}],
            stop_reason=stop_reason,
            input_tokens=12,
            output_tokens=len(pieces),
        )
    )
    return events


def build_app(
    *,
    llm: Any | None = None,
    upstream: Any | None = None,
    store: MemorySessionStore | None = None,
    settings: Settings | None = None,
) -> tuple[FastAPI, Container]:
    settings = settings or make_settings()
    store = store or MemorySessionStore()
    upstream = upstream or RecordingUpstream()
    llm = llm or MockLLM()
    container = Container(
        deps=ChatDeps(llm=llm, upstream=upstream, store=store),
        store=store,
        upstream=upstream,
    )
    return create_app(settings, container), container


@pytest.fixture
def upstream() -> RecordingUpstream:
    return RecordingUpstream()


@pytest.fixture
def store() -> MemorySessionStore:
    return MemorySessionStore()


@pytest.fixture
def client_factory() -> Callable[..., TestClient]:
    def factory(**kwargs: Any) -> TestClient:
        app, _ = build_app(**kwargs)
        return TestClient(app)

    return factory


@pytest.fixture
def client(upstream: RecordingUpstream, store: MemorySessionStore) -> TestClient:
    app, _ = build_app(upstream=upstream, store=store)
    return TestClient(app)


def parse_sse(body: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in body.strip().split("\n\n"):
        name = None
        data = None
        for line in block.splitlines():
            if line.startswith("event: "):
                name = line[len("event: ") :]
            elif line.startswith("data: "):
                data = json.loads(line[len("data: ") :])
        if name is not None and data is not None:
            events.append((name, data))
    return events


def event_names(events: Iterable[tuple[str, dict[str, Any]]]) -> list[str]:
    return [name for name, _ in events]


@pytest.fixture(autouse=True)
def _observability_configured() -> None:
    observability.configure(make_settings())
