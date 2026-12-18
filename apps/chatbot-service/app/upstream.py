from __future__ import annotations

from typing import Any, Protocol

import httpx
from ddtrace import tracer
from ddtrace.propagation.http import HTTPPropagator


class UpstreamError(Exception):
    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class Upstream(Protocol):
    async def request(
        self,
        service: str,
        method: str,
        path: str,
        token: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
    ) -> Any: ...


def _trace_headers() -> dict[str, str]:
    headers: dict[str, str] = {}
    span = tracer.current_span()
    if span is not None:
        HTTPPropagator.inject(span.context, headers)
    return headers


class HttpUpstream:
    def __init__(
        self,
        member_base_url: str,
        provider_base_url: str,
        timeout_seconds: float,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._bases = {"member": member_base_url, "provider": provider_base_url}
        self._client = client or httpx.AsyncClient(timeout=timeout_seconds)

    async def aclose(self) -> None:
        await self._client.aclose()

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
        headers = {"Authorization": f"Bearer {token}", **_trace_headers()}
        url = f"{self._bases[service]}/api/v1{path}"
        try:
            response = await self._client.request(
                method, url, params=params, json=json_body, headers=headers
            )
        except httpx.TimeoutException as exc:
            raise UpstreamError("The service timed out. Please try again.") from exc
        except httpx.HTTPError as exc:
            raise UpstreamError("The service is unavailable right now.") from exc

        if response.status_code >= 400:
            raise UpstreamError(_error_message(response), status_code=response.status_code)
        if response.status_code == 204 or not response.content:
            return None
        return response.json()


def _error_message(response: httpx.Response) -> str:
    try:
        body = response.json()
        message = body["error"]["message"]
        if isinstance(message, str):
            return message
    except (ValueError, KeyError, TypeError):
        pass
    return f"Request failed with status {response.status_code}"


_MEMBER = {
    "memberId": 1,
    "memberNumber": "HW100000001",
    "firstName": "Alex",
    "lastName": "Rivera",
    "email": "demo.member@example.com",
    "dob": "1985-04-12",
    "zip": "55374",
    "plan": {"planId": 1, "name": "Choice PPO Gold", "type": "PPO"},
}

_ID_CARD = {
    "memberId": 1,
    "memberNumber": "HW100000001",
    "memberName": "Alex Rivera",
    "groupNumber": "GRP-88421",
    "planName": "Choice PPO Gold",
    "planType": "PPO",
    "effectiveDate": "2025-01-01",
    "rxBin": "610279",
    "rxPcn": "9999",
    "rxGroup": "HWRX01",
    "copays": {"primaryCare": 20, "specialist": 40, "urgentCare": 60, "emergencyRoom": 250},
    "payerId": "87726",
    "memberServicesPhone": "1-800-555-0100",
    "providerServicesPhone": "1-800-555-0101",
}

_PROVIDERS = [
    {
        "providerId": 42,
        "type": "dentist",
        "name": "Dr. Priya Nair, DDS",
        "practiceName": "Northstar Family Dental",
        "specialty": "General Dentistry",
        "address": "123 Main St",
        "city": "Rogers",
        "state": "MN",
        "zip": "55374",
        "phone": "763-555-0142",
        "latitude": 45.1888,
        "longitude": -93.5533,
        "distanceMiles": 1.4,
        "acceptingNewPatients": True,
        "networkTier": "Tier 1",
        "hours": "Mon-Fri 8am-5pm",
        "open24Hours": False,
    },
    {
        "providerId": 57,
        "type": "medical",
        "name": "Dr. Sam Okafor, MD",
        "practiceName": "Lakeside Family Medicine",
        "specialty": "Family Medicine",
        "address": "88 Lake Rd",
        "city": "Rogers",
        "state": "MN",
        "zip": "55374",
        "phone": "763-555-0177",
        "latitude": 45.1902,
        "longitude": -93.5481,
        "distanceMiles": 2.2,
        "acceptingNewPatients": False,
        "networkTier": "Tier 1",
        "hours": "Mon-Fri 7am-6pm",
        "open24Hours": False,
    },
]

_PROGRAMS = [
    {
        "programId": 3,
        "name": "Walk 10K Challenge",
        "category": "Fitness",
        "description": "Build up to a 10K walk over eight weeks.",
        "durationWeeks": 8,
        "reward": "$50 gift card",
        "enrolled": False,
    },
    {
        "programId": 5,
        "name": "Sleep Smart",
        "category": "Sleep",
        "description": "Build a consistent sleep routine.",
        "durationWeeks": 4,
        "reward": "$20 gift card",
        "enrolled": False,
    },
]


class MockUpstream:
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
        params = params or {}
        if (service, method, path) == ("member", "GET", "/members/me"):
            return _MEMBER
        if (service, method, path) == ("member", "GET", "/members/me/id-card"):
            return _ID_CARD
        if (service, method, path) == ("provider", "GET", "/providers"):
            items = [p for p in _PROVIDERS if p["type"] == params.get("type")]
            return {"total": len(items), "page": 1, "pageSize": 20, "items": items}
        if (service, method, path) == ("member", "GET", "/wellness/programs"):
            category = params.get("category")
            items = [p for p in _PROGRAMS if category is None or p["category"] == category]
            return items
        if service == "member" and method == "POST" and path.endswith("/enroll"):
            program_id = int(path.split("/")[3])
            program = next((p for p in _PROGRAMS if p["programId"] == program_id), None)
            if program is None:
                raise UpstreamError("Program not found", status_code=404)
            return {
                "enrollmentId": 10,
                "programId": program_id,
                "programName": program["name"],
                "enrolledAt": "2025-06-01T14:03:00Z",
                "status": "active",
            }
        raise UpstreamError("Not found", status_code=404)
