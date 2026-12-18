from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from tests.conftest import auth, make_token


def _assert_error(response, status: int, code: str) -> dict:
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body["error"]) == {"code", "message", "traceId"}
    assert body["error"]["code"] == code
    return body


def test_healthz_and_readyz_need_no_token(client: TestClient) -> None:
    assert client.get("/healthz").json() == {"status": "ok"}
    response = client.get("/readyz")
    assert response.status_code == 200
    assert response.json() == {"status": "ready"}


def test_missing_authorization_is_401(client: TestClient) -> None:
    _assert_error(client.post("/api/v1/chat", json={"message": "hi"}), 401, "unauthorized")


def test_non_bearer_scheme_is_401(client: TestClient) -> None:
    response = client.get(
        "/api/v1/chat/sessions/00000000-0000-0000-0000-000000000001",
        headers={"Authorization": "Basic abc"},
    )
    _assert_error(response, 401, "unauthorized")


@pytest.mark.parametrize(
    "token",
    [
        make_token(key="x" * 40),
        make_token(issuer="someone-else"),
        make_token(audience="someone-else"),
        make_token(expires_in=-30),
        make_token(include_sub=False),
        "not-a-jwt",
    ],
)
def test_invalid_tokens_are_401(client: TestClient, token: str) -> None:
    response = client.post(
        "/api/v1/chat",
        json={"message": "hi"},
        headers={"Authorization": f"Bearer {token}"},
    )
    _assert_error(response, 401, "unauthorized")


def test_token_with_none_algorithm_is_rejected(client: TestClient) -> None:
    now = int(time.time())
    forged = jwt.encode(
        {"sub": "1", "iat": now, "exp": now + 60, "iss": "healthweb-demo", "aud": "healthweb-demo"},
        key=None,
        algorithm="none",
    )
    response = client.get(
        "/api/v1/chat/sessions/00000000-0000-0000-0000-000000000001",
        headers={"Authorization": f"Bearer {forged}"},
    )
    _assert_error(response, 401, "unauthorized")


def test_valid_token_passes_auth(client: TestClient) -> None:
    response = client.get(
        "/api/v1/chat/sessions/00000000-0000-0000-0000-000000000001", headers=auth(1)
    )
    _assert_error(response, 404, "not_found")
