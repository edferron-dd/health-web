from __future__ import annotations

from fastapi.testclient import TestClient

from app.sse import sse_event
from tests.conftest import auth, event_names, parse_sse


def test_sse_frame_format() -> None:
    frame = sse_event("token", {"text": "Hi"})
    assert frame == 'event: token\ndata: {"text":"Hi"}\n\n'


def test_chat_streams_session_first_and_done_last(client: TestClient) -> None:
    response = client.post(
        "/api/v1/chat",
        json={"message": "Hello there"},
        headers=auth(1),
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")

    events = parse_sse(response.text)
    names = event_names(events)
    assert names[0] == "session"
    assert names[-1] == "done"
    assert "token" in names
    assert "error" not in names

    session_id = events[0][1]["sessionId"]
    assert len(session_id) == 36
    done = events[-1][1]
    assert done["stopReason"] == "end_turn"
    assert set(done["usage"]) == {"inputTokens", "outputTokens"}


def test_stream_has_no_error_event_for_happy_path(client: TestClient) -> None:
    response = client.post("/api/v1/chat", json={"message": "hi"}, headers=auth(1))
    assert all(name != "error" for name, _ in parse_sse(response.text))
