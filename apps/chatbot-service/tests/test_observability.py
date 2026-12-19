from __future__ import annotations

import io
import json
import logging
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import observability
from app.llm import LLMError
from tests.conftest import (
    FailingLLM,
    ScriptedLLM,
    auth,
    build_app,
    make_settings,
    make_token,
    text_turn,
    tool_turn,
)


@pytest.fixture
def log_stream() -> Any:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(observability._JsonFormatter("healthweb-chatbot", "test", "0.0.0"))
    logger = logging.getLogger(observability.LOGGER_NAME)
    logger.addHandler(handler)
    try:
        yield stream
    finally:
        logger.removeHandler(handler)


def _records(stream: io.StringIO) -> list[dict[str, Any]]:
    return [json.loads(line) for line in stream.getvalue().splitlines() if line]


class _FakeStatsd:
    def __init__(self) -> None:
        self.points: list[tuple[str, Any, Any]] = []

    def distribution(self, name: str, value: float, tags: list[str] | None = None) -> None:
        self.points.append((name, value, tags))

    def increment(self, name: str, value: int = 1, tags: list[str] | None = None) -> None:
        self.points.append((name, value, tags))


def test_turn_logs_exclude_message_body_and_token(log_stream: io.StringIO) -> None:
    marker = "private-marker-7731"
    token = make_token(1)
    app, _ = build_app(llm=ScriptedLLM([text_turn("hello")]))
    response = TestClient(app).post(
        "/api/v1/chat",
        json={"message": f"my note {marker}"},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    output = log_stream.getvalue()
    assert "chat.turn_finished" in output
    assert marker not in output
    assert token not in output


def test_only_allow_listed_fields_are_written(log_stream: io.StringIO) -> None:
    observability.log(
        logging.INFO, "probe", route="/api/v1/chat", token="abc", body="secret", member_id=1
    )

    [record] = _records(log_stream)
    assert record["message"] == "probe"
    assert record["route"] == "/api/v1/chat"
    assert record["member_id"] == 1
    assert "token" not in record
    assert "body" not in record


def test_failed_turn_log_carries_trace_ids(log_stream: io.StringIO) -> None:
    app, _ = build_app(llm=FailingLLM(LLMError("APIConnectionError")))
    TestClient(app).post("/api/v1/chat", json={"message": "hi"}, headers=auth(1))

    [record] = [r for r in _records(log_stream) if r["message"] == "chat.llm_failed"]
    assert record["code"] == "upstream_error"
    assert record["dd.trace_id"]
    assert record["dd.span_id"]


def test_turn_emits_llm_tool_and_token_metrics(monkeypatch: pytest.MonkeyPatch) -> None:
    llm = ScriptedLLM([[tool_turn("get_id_card", {})], text_turn("ok")])
    app, _ = build_app(llm=llm)
    fake = _FakeStatsd()
    monkeypatch.setattr(observability, "_statsd", fake)
    TestClient(app).post("/api/v1/chat", json={"message": "card"}, headers=auth(1))

    names = {name for name, _, _ in fake.points}
    assert names >= {
        "healthweb.chat.llm.latency_ms",
        "healthweb.chat.tokens.input",
        "healthweb.chat.tokens.output",
        "healthweb.chat.tool_calls",
        "healthweb.chat.first_token_ms",
    }
    assert ("healthweb.chat.tool_calls", 1, ["tool:get_id_card", "result:ok"]) in fake.points
    assert sum(v for n, v, _ in fake.points if n == "healthweb.chat.tokens.input") == 22
    assert sum(v for n, v, _ in fake.points if n == "healthweb.chat.tokens.output") == 6


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("verbose", observability.VERBOSE),
        (" Verbose ", observability.VERBOSE),
        ("trace", observability.VERBOSE),
        ("debug", logging.DEBUG),
        ("warning", logging.WARNING),
        ("", logging.INFO),
        (None, logging.INFO),
        ("nonsense", logging.INFO),
    ],
)
def test_parse_level_reads_log_level_names(value: str | None, expected: int) -> None:
    assert observability.parse_level(value) == expected


def test_configure_applies_log_level() -> None:
    logger = logging.getLogger(observability.LOGGER_NAME)
    try:
        observability.configure(make_settings(LOG_LEVEL="verbose"))
        assert logger.level == observability.VERBOSE
        assert logging.getLevelName(observability.VERBOSE) == "VERBOSE"
    finally:
        observability.configure(make_settings())
    assert logger.level == logging.INFO


def test_error_logs_carry_error_tracking_fields(log_stream: io.StringIO) -> None:
    try:
        raise RuntimeError("store offline")
    except RuntimeError as exc:
        observability.log(logging.ERROR, "readyz.failed", exc=exc, code="RuntimeError")
    record = _records(log_stream)[-1]
    assert record["level"] == "ERROR"
    assert record["error.kind"] == "RuntimeError"
    assert record["error.message"] == "store offline"
    assert "Traceback" in record["error.stack"]


def test_logs_without_exception_have_no_error_fields(log_stream: io.StringIO) -> None:
    observability.log(logging.INFO, "chat.turn_finished")
    assert "error.kind" not in _records(log_stream)[-1]
