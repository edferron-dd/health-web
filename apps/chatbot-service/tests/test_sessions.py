from __future__ import annotations

from fastapi.testclient import TestClient

from app.store import MemorySessionStore
from tests.conftest import ScriptedLLM, auth, build_app, parse_sse, text_turn

SESSION_ID = "00000000-0000-0000-0000-00000000abcd"


def _start(client: TestClient, member_id: int = 1, message: str = "Hello") -> str:
    response = client.post("/api/v1/chat", json={"message": message}, headers=auth(member_id))
    assert response.status_code == 200
    return parse_sse(response.text)[0][1]["sessionId"]


def test_second_message_continues_the_same_session(client: TestClient) -> None:
    session_id = _start(client, message="First question")
    response = client.post(
        "/api/v1/chat",
        json={"sessionId": session_id, "message": "Second question"},
        headers=auth(1),
    )
    assert parse_sse(response.text)[0] == ("session", {"sessionId": session_id})

    body = client.get(f"/api/v1/chat/sessions/{session_id}", headers=auth(1)).json()
    assert body["sessionId"] == session_id
    assert [m["role"] for m in body["messages"]] == ["user", "assistant", "user", "assistant"]
    assert body["messages"][0]["content"] == "First question"
    assert body["messages"][2]["content"] == "Second question"
    assert all("createdAt" in m and m["createdAt"].endswith("Z") for m in body["messages"])


def test_model_receives_prior_turns_in_history(store: MemorySessionStore) -> None:
    llm = ScriptedLLM(turns=[text_turn("one"), text_turn("two")])
    app, _ = build_app(llm=llm, store=store)
    client = TestClient(app)

    session_id = _start(client, message="alpha")
    client.post("/api/v1/chat", json={"sessionId": session_id, "message": "beta"}, headers=auth(1))

    second_call_messages = llm.calls[1]["messages"]
    assert [m["content"] for m in second_call_messages] == [
        "alpha",
        [{"type": "text", "text": "one"}],
        "beta",
    ]


def test_get_returns_text_only_messages(client: TestClient) -> None:
    session_id = _start(client, message="Show my ID card")
    body = client.get(f"/api/v1/chat/sessions/{session_id}", headers=auth(1)).json()
    user, assistant = body["messages"]
    assert set(user) == {"role", "content", "createdAt"}
    assert user["role"] == "user" and user["content"] == "Show my ID card"
    assert assistant["role"] == "assistant"
    assert "HW100000001" in assistant["content"]


def test_other_members_session_is_404_for_get_post_and_delete(client: TestClient) -> None:
    session_id = _start(client, member_id=1)

    assert client.get(f"/api/v1/chat/sessions/{session_id}", headers=auth(2)).status_code == 404
    post = client.post(
        "/api/v1/chat", json={"sessionId": session_id, "message": "sneaky"}, headers=auth(2)
    )
    assert post.status_code == 404
    assert post.json()["error"]["code"] == "not_found"
    assert client.delete(f"/api/v1/chat/sessions/{session_id}", headers=auth(2)).status_code == 404

    still_there = client.get(f"/api/v1/chat/sessions/{session_id}", headers=auth(1))
    assert still_there.status_code == 200
    assert len(still_there.json()["messages"]) == 2


def test_delete_returns_204_then_404(client: TestClient) -> None:
    session_id = _start(client)
    assert client.delete(f"/api/v1/chat/sessions/{session_id}", headers=auth(1)).status_code == 204
    assert client.get(f"/api/v1/chat/sessions/{session_id}", headers=auth(1)).status_code == 404
    assert client.delete(f"/api/v1/chat/sessions/{session_id}", headers=auth(1)).status_code == 404


def test_malformed_session_id_is_400(client: TestClient) -> None:
    get = client.get("/api/v1/chat/sessions/not-a-uuid", headers=auth(1))
    assert get.status_code == 400
    assert get.json()["error"]["code"] == "validation_failed"

    post = client.post("/api/v1/chat", json={"sessionId": "nope", "message": "hi"}, headers=auth(1))
    assert post.status_code == 400
    assert post.json()["error"]["code"] == "validation_failed"


def test_blank_or_missing_message_is_400(client: TestClient) -> None:
    blank = client.post("/api/v1/chat", json={"message": "   "}, headers=auth(1))
    assert blank.status_code == 400
    assert blank.json()["error"]["code"] == "validation_failed"

    missing = client.post("/api/v1/chat", json={}, headers=auth(1))
    assert missing.status_code == 400
    assert missing.json()["error"]["code"] == "validation_failed"


def test_rejected_post_creates_nothing(client: TestClient, store: MemorySessionStore) -> None:
    session_id = _start(client, member_id=1)
    before = len(store._sessions[session_id].messages)  # noqa: SLF001
    client.post("/api/v1/chat", json={"sessionId": session_id, "message": "x"}, headers=auth(2))
    assert len(store._sessions[session_id].messages) == before  # noqa: SLF001


def test_session_id_in_path_is_case_insensitive_uuid(client: TestClient) -> None:
    session_id = _start(client)
    response = client.get(f"/api/v1/chat/sessions/{session_id.upper()}", headers=auth(1))
    assert response.status_code == 200
    assert response.json()["sessionId"] == session_id
