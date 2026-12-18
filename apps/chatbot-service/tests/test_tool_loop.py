from __future__ import annotations

from datetime import UTC, datetime

from fastapi.testclient import TestClient

from app.chat import ChatDeps, run_chat_turn
from app.llm import LLMError, LLMResult
from app.store import MemorySessionStore, StoredMessage, select_history
from app.upstream import UpstreamError
from tests.conftest import (
    FailingLLM,
    RecordingUpstream,
    ScriptedLLM,
    auth,
    build_app,
    make_token,
    parse_sse,
    text_turn,
    tool_turn,
)


def _post(client: TestClient, message: str = "Show my ID card", member_id: int = 1):
    return client.post("/api/v1/chat", json={"message": message}, headers=auth(member_id))


def _session_id(events) -> str:
    return events[0][1]["sessionId"]


def _tool_events(events) -> list[tuple[str, str]]:
    return [(d["name"], d["status"]) for name, d in events if name == "tool_call"]


def _tool_result_blocks(messages) -> list[dict]:
    return [
        block
        for message in messages
        if message["role"] == "user" and not isinstance(message["content"], str)
        for block in message["content"]
        if block.get("type") == "tool_result"
    ]


def test_single_tool_call_then_answer(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    llm = ScriptedLLM([[tool_turn("get_id_card", {})], text_turn("Your card is ready.")])
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert _tool_events(events) == [("get_id_card", "started"), ("get_id_card", "completed")]
    assert events[-1][0] == "done"
    assert [(c["service"], c["method"], c["path"]) for c in upstream.calls] == [
        ("member", "GET", "/members/me/id-card")
    ]
    results = _tool_result_blocks(llm.calls[1]["messages"])
    assert len(results) == 1 and results[0]["is_error"] is False


def test_caller_jwt_is_forwarded_to_upstream(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    token = make_token(1)
    llm = ScriptedLLM([[tool_turn("get_member_profile", {})], text_turn("Hi Alex.")])
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    TestClient(app).post(
        "/api/v1/chat", json={"message": "who am i"}, headers={"Authorization": f"Bearer {token}"}
    )
    assert upstream.calls[0]["token"] == token


def test_upstream_failure_is_reported_as_failed_tool_and_turn_continues(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    upstream.fail_with = UpstreamError("The service is unavailable right now.", status_code=502)
    llm = ScriptedLLM([[tool_turn("get_id_card", {})], text_turn("I could not reach it.")])
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert ("get_id_card", "failed") in _tool_events(events)
    assert events[-1][0] == "done"
    result = _tool_result_blocks(llm.calls[1]["messages"])[0]
    assert result["is_error"] is True
    assert "unavailable" in result["content"]


def test_six_tool_iterations_are_allowed(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    turns = [[tool_turn("get_id_card", {}, tool_id=f"t{i}")] for i in range(6)]
    turns.append(text_turn("Done."))
    llm = ScriptedLLM(turns)
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert events[-1][0] == "done"
    assert len(upstream.calls) == 6
    assert len(llm.calls) == 7


def test_seventh_tool_iteration_stops_the_turn(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    turns = [[tool_turn("get_id_card", {}, tool_id=f"t{i}")] for i in range(7)]
    llm = ScriptedLLM(turns)
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    client = TestClient(app)
    events = parse_sse(_post(client).text)

    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "internal"
    assert "done" not in [name for name, _ in events]
    assert len(upstream.calls) == 6
    session_id = _session_id(events)
    assert store._sessions[session_id].messages == []  # noqa: SLF001


def test_invalid_tool_input_is_returned_as_error_without_calling_upstream(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    llm = ScriptedLLM(
        [[tool_turn("search_providers", {"type": "dentistry", "zip": "55374"})], text_turn("Oops.")]
    )
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert ("search_providers", "failed") in _tool_events(events)
    assert upstream.calls == []
    result = _tool_result_blocks(llm.calls[1]["messages"])[0]
    assert result["is_error"] is True


def test_unknown_tool_name_is_not_executed(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    llm = ScriptedLLM([[tool_turn("delete_everything", {})], text_turn("Sorry.")])
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert ("delete_everything", "failed") in _tool_events(events)
    assert upstream.calls == []


def test_tool_use_cut_off_by_max_tokens_is_refused(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    truncated = LLMResult(
        content=[{"type": "tool_use", "id": "t1", "name": "get_id_card", "input": {}}],
        stop_reason="max_tokens",
        input_tokens=1,
        output_tokens=1,
    )
    llm = ScriptedLLM([[truncated]])
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    events = parse_sse(_post(TestClient(app)).text)

    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "internal"
    assert upstream.calls == []


def test_llm_error_maps_to_upstream_error_and_persists_nothing(store: MemorySessionStore) -> None:
    app, _ = build_app(llm=FailingLLM(LLMError("APIConnectionError")), store=store)
    client = TestClient(app)
    events = parse_sse(_post(client).text)

    assert events[-1] == (
        "error",
        {
            "code": "upstream_error",
            "message": "The assistant is unavailable right now. Please try again.",
        },
    )
    assert store._sessions[_session_id(events)].messages == []  # noqa: SLF001


def test_tool_history_is_kept_for_the_next_turn(
    upstream: RecordingUpstream, store: MemorySessionStore
) -> None:
    llm = ScriptedLLM(
        [
            [tool_turn("get_id_card", {}, tool_id="toolu_a")],
            text_turn("Here is your card."),
            text_turn("Still here."),
        ]
    )
    app, _ = build_app(llm=llm, upstream=upstream, store=store)
    client = TestClient(app)
    session_id = _session_id(parse_sse(_post(client).text))
    client.post(
        "/api/v1/chat", json={"sessionId": session_id, "message": "thanks"}, headers=auth(1)
    )

    third_call = llm.calls[2]["messages"]
    tool_use_ids = [
        block["id"]
        for message in third_call
        if message["role"] == "assistant" and not isinstance(message["content"], str)
        for block in message["content"]
        if block["type"] == "tool_use"
    ]
    assert tool_use_ids == ["toolu_a"]
    assert _tool_result_blocks(third_call)[0]["tool_use_id"] == "toolu_a"


async def test_first_token_is_yielded_before_the_llm_finishes() -> None:
    llm = ScriptedLLM([text_turn("Hel", "lo")])
    store = MemorySessionStore()
    session_id = await store.create_session(1)
    stream = run_chat_turn(
        ChatDeps(llm=llm, upstream=RecordingUpstream(), store=store),
        session_id=session_id,
        member_id=1,
        token="token",
        message="hi",
    )
    name, data = await stream.__anext__()
    assert (name, data) == ("token", {"text": "Hel"})
    assert llm.finished is False
    await stream.aclose()


def test_select_history_starts_on_a_plain_user_turn() -> None:
    now = datetime.now(UTC)
    pattern = [
        StoredMessage("user", "question", now),
        StoredMessage(
            "assistant", [{"type": "tool_use", "id": "t", "name": "x", "input": {}}], now
        ),
        StoredMessage("user", [{"type": "tool_result", "tool_use_id": "t", "content": "{}"}], now),
        StoredMessage("assistant", [{"type": "text", "text": "answer"}], now),
    ]
    messages = pattern * 7 + pattern[:2]
    window = select_history(messages, 20)

    assert len(window) == 18
    assert window == messages[12:]
    assert window[0].content == "question"


def test_select_history_drops_leading_tool_results_in_window() -> None:
    now = datetime.now(UTC)
    messages = [
        StoredMessage("user", [{"type": "tool_result", "tool_use_id": "t", "content": "{}"}], now),
        StoredMessage("assistant", [{"type": "text", "text": "a"}], now),
        StoredMessage("user", "next", now),
    ]
    assert [m.content for m in select_history(messages, 20)] == ["next"]
    assert select_history(messages[:1], 20) == []
