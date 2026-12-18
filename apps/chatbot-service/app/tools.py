from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from jsonschema import Draft202012Validator

from app.upstream import Upstream, UpstreamError

CATEGORIES = [
    "Fitness",
    "Nutrition",
    "Mental Health",
    "Preventive Care",
    "Tobacco Cessation",
    "Sleep",
]

_EMPTY_OBJECT: dict[str, Any] = {"type": "object", "properties": {}, "additionalProperties": False}


@dataclass(frozen=True)
class ToolRequest:
    service: str
    method: str
    path: str
    params: dict[str, str] | None = None
    json_body: Any = None


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict[str, Any]
    build: Callable[[dict[str, Any]], ToolRequest]

    def definition(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.input_schema,
            "eager_input_streaming": True,
        }


def _search_providers_request(args: dict[str, Any]) -> ToolRequest:
    params = {"type": args["type"], "zip": args["zip"]}
    if "radius" in args:
        params["radius"] = str(args["radius"])
    if "specialty" in args:
        params["specialty"] = args["specialty"]
    if "name" in args:
        params["name"] = args["name"]
    if "acceptingNew" in args:
        params["acceptingNew"] = "true" if args["acceptingNew"] else "false"
    return ToolRequest("provider", "GET", "/providers", params=params)


def _list_programs_request(args: dict[str, Any]) -> ToolRequest:
    params = {"category": args["category"]} if "category" in args else None
    return ToolRequest("member", "GET", "/wellness/programs", params=params)


def _enroll_request(args: dict[str, Any]) -> ToolRequest:
    return ToolRequest("member", "POST", f"/wellness/programs/{args['programId']}/enroll")


TOOLS: tuple[ToolSpec, ...] = (
    ToolSpec(
        name="get_member_profile",
        description=(
            "Get the signed-in member's profile and plan. Use for questions about the "
            "member's own details."
        ),
        input_schema=_EMPTY_OBJECT,
        build=lambda _args: ToolRequest("member", "GET", "/members/me"),
    ),
    ToolSpec(
        name="get_id_card",
        description=(
            "Get the signed-in member's ID card details, including group number, RX "
            "information, copays, and member services phone numbers."
        ),
        input_schema=_EMPTY_OBJECT,
        build=lambda _args: ToolRequest("member", "GET", "/members/me/id-card"),
    ),
    ToolSpec(
        name="search_providers",
        description=(
            "Search the provider directory near a ZIP code. Use type 'dentist' for dentists."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "type": {"type": "string", "enum": ["medical", "dentist", "vision", "pharmacy"]},
                "zip": {"type": "string", "pattern": "^[0-9]{5}$"},
                "radius": {"type": "integer", "minimum": 1, "maximum": 100},
                "specialty": {"type": "string", "minLength": 1},
                "name": {"type": "string", "minLength": 1},
                "acceptingNew": {"type": "boolean"},
            },
            "required": ["type", "zip"],
            "additionalProperties": False,
        },
        build=_search_providers_request,
    ),
    ToolSpec(
        name="list_wellness_programs",
        description=(
            "List wellness programs, optionally filtered by category. Each program says "
            "whether the member is enrolled."
        ),
        input_schema={
            "type": "object",
            "properties": {"category": {"type": "string", "enum": CATEGORIES}},
            "additionalProperties": False,
        },
        build=_list_programs_request,
    ),
    ToolSpec(
        name="enroll_in_wellness_program",
        description=(
            "Enroll the member in a wellness program by programId. Only call this after the "
            "member has explicitly confirmed the enrollment."
        ),
        input_schema={
            "type": "object",
            "properties": {"programId": {"type": "integer", "minimum": 1}},
            "required": ["programId"],
            "additionalProperties": False,
        },
        build=_enroll_request,
    ),
)

TOOLS_BY_NAME: dict[str, ToolSpec] = {tool.name: tool for tool in TOOLS}
TOOL_DEFINITIONS: list[dict[str, Any]] = [tool.definition() for tool in TOOLS]
_VALIDATORS: dict[str, Draft202012Validator] = {
    tool.name: Draft202012Validator(tool.input_schema) for tool in TOOLS
}


@dataclass(frozen=True)
class ToolOutcome:
    ok: bool
    content: str


def _error(message: str) -> ToolOutcome:
    return ToolOutcome(ok=False, content=json.dumps({"error": message}))


async def execute_tool(name: str, tool_input: Any, token: str, upstream: Upstream) -> ToolOutcome:
    spec = TOOLS_BY_NAME.get(name)
    if spec is None:
        return _error("Unknown tool")
    if not isinstance(tool_input, dict):
        return _error("Invalid tool input")
    errors = sorted(_VALIDATORS[name].iter_errors(tool_input), key=lambda e: list(e.path))
    if errors:
        return _error(f"Invalid tool input: {errors[0].message}")

    request = spec.build(tool_input)
    try:
        result = await upstream.request(
            request.service,
            request.method,
            request.path,
            token,
            params=request.params,
            json_body=request.json_body,
        )
    except UpstreamError as exc:
        return _error(exc.message)
    return ToolOutcome(ok=True, content=json.dumps(result))
