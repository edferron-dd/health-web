from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import RecordingUpstream, auth, build_app, parse_sse


def _chat(client: TestClient, message: str, session_id: str | None = None):
    body: dict[str, str] = {"message": message}
    if session_id is not None:
        body["sessionId"] = session_id
    response = client.post("/api/v1/chat", json=body, headers=auth(1))
    assert response.status_code == 200
    events = parse_sse(response.text)
    text = "".join(data["text"] for name, data in events if name == "token")
    return events, text


def _tool_started(events) -> list[str]:
    return [d["name"] for name, d in events if name == "tool_call" and d["status"] == "started"]


def test_show_my_id_card_calls_id_card_and_answers_with_api_data(
    upstream: RecordingUpstream,
) -> None:
    app, _ = build_app(upstream=upstream)
    events, text = _chat(TestClient(app), "Show my ID card")

    assert _tool_started(events) == ["get_id_card"]
    assert [(c["method"], c["path"]) for c in upstream.calls] == [("GET", "/members/me/id-card")]
    assert "HW100000001" in text
    assert "GRP-88421" in text
    assert events[-1][0] == "done"


def test_find_a_dentist_searches_providers_by_zip(upstream: RecordingUpstream) -> None:
    app, _ = build_app(upstream=upstream)
    events, text = _chat(TestClient(app), "Find a dentist near 55374")

    assert _tool_started(events) == ["search_providers"]
    assert upstream.calls[0]["path"] == "/providers"
    assert upstream.calls[0]["params"] == {"type": "dentist", "zip": "55374"}
    assert "Dr. Priya Nair" in text


def test_enrollment_asks_for_confirmation_before_enrolling(upstream: RecordingUpstream) -> None:
    app, _ = build_app(upstream=upstream)
    client = TestClient(app)

    events, text = _chat(client, "Sign me up for the Walk 10K Challenge")
    session_id = events[0][1]["sessionId"]
    assert "reply yes" in text.lower()
    assert _tool_started(events) == []
    assert [c for c in upstream.calls if c["method"] == "POST"] == []

    events, text = _chat(client, "yes", session_id)
    assert _tool_started(events) == ["enroll_in_wellness_program"]
    assert upstream.calls[-1]["method"] == "POST"
    assert upstream.calls[-1]["path"] == "/wellness/programs/3/enroll"
    assert "Walk 10K Challenge" in text
