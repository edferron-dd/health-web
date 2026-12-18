from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from app.upstream import HttpUpstream, UpstreamError


def _upstream(handler: Any) -> HttpUpstream:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return HttpUpstream("http://member.test", "http://provider.test", 5.0, client=client)


async def test_forwards_bearer_token_and_versioned_path_with_params() -> None:
    seen: dict[str, httpx.Request] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = request
        return httpx.Response(200, json={"ok": True})

    result = await _upstream(handler).request(
        "member", "GET", "/members/me", "tok-123", params={"type": "dentist"}
    )

    request = seen["request"]
    assert request.headers["Authorization"] == "Bearer tok-123"
    assert str(request.url) == "http://member.test/api/v1/members/me?type=dentist"
    assert result == {"ok": True}


async def test_provider_service_uses_provider_base_url() -> None:
    seen: dict[str, httpx.Request] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = request
        return httpx.Response(200, json=[])

    await _upstream(handler).request("provider", "GET", "/providers", "t", params={"zip": "55374"})
    assert seen["request"].url.host == "provider.test"
    assert seen["request"].url.path == "/api/v1/providers"


async def test_json_body_is_sent_on_post() -> None:
    seen: dict[str, httpx.Request] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["request"] = request
        return httpx.Response(200, json={})

    await _upstream(handler).request(
        "member", "POST", "/wellness/programs/3/enroll", "t", json_body={"note": "x"}
    )
    assert seen["request"].method == "POST"
    assert json.loads(seen["request"].content) == {"note": "x"}


async def test_error_envelope_message_is_surfaced() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            404,
            json={"error": {"code": "not_found", "message": "Program not found", "traceId": "t"}},
        )

    with pytest.raises(UpstreamError) as exc_info:
        await _upstream(handler).request("member", "POST", "/wellness/programs/99/enroll", "t")
    assert exc_info.value.message == "Program not found"
    assert exc_info.value.status_code == 404


async def test_non_json_error_body_uses_generic_message() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="<html>boom</html>")

    with pytest.raises(UpstreamError) as exc_info:
        await _upstream(handler).request("member", "GET", "/members/me", "t")
    assert exc_info.value.message == "Request failed with status 500"
    assert exc_info.value.status_code == 500


async def test_timeout_maps_to_upstream_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(UpstreamError) as exc_info:
        await _upstream(handler).request("member", "GET", "/members/me", "t")
    assert exc_info.value.message == "The service timed out. Please try again."
    assert exc_info.value.status_code is None


async def test_connection_error_maps_to_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(UpstreamError) as exc_info:
        await _upstream(handler).request("member", "GET", "/members/me", "t")
    assert exc_info.value.message == "The service is unavailable right now."


async def test_no_content_returns_none() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(204)

    assert await _upstream(handler).request("member", "DELETE", "/x", "t") is None
