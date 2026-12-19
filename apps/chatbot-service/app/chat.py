from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

from ddtrace import tracer

from app import observability
from app.llm import LLM, LLMError, LLMResult, TextDelta
from app.prompts import SYSTEM_PROMPT
from app.store import SessionStore, select_history
from app.tools import TOOL_DEFINITIONS, TOOLS_BY_NAME, execute_tool
from app.upstream import Upstream

MAX_TOOL_ITERATIONS = 6
HISTORY_LIMIT = 20
ROUTE = "/api/v1/chat"


@dataclass(frozen=True)
class ChatDeps:
    llm: LLM
    upstream: Upstream
    store: SessionStore


class TurnFailed(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


Event = tuple[str, dict[str, Any]]


async def run_chat_turn(
    deps: ChatDeps,
    *,
    session_id: str,
    member_id: int,
    token: str,
    message: str,
) -> AsyncIterator[Event]:
    started = time.monotonic()
    status = "ok"
    reply: list[str] = []
    with (
        tracer.trace(
            "chat.request", service=observability.service_name(), resource=f"POST {ROUTE}"
        ) as root,
        observability.llmobs_agent(session_id, message) as agent_result,
    ):
        root.set_tag("http.route", ROUTE)
        root.set_tag("chat.session_id", session_id)
        try:
            async for event in _run(deps, session_id, token, message):
                if event[0] == "token":
                    reply.append(event[1]["text"])
                yield event
        except TurnFailed as exc:
            status = exc.code
            yield "error", {"code": exc.code, "message": exc.message}
        except LLMError as exc:
            status = "upstream_error"
            observability.log(logging.ERROR, "chat.llm_failed", exc=exc, route=ROUTE, code=status)
            yield (
                "error",
                {
                    "code": "upstream_error",
                    "message": "The assistant is unavailable right now. Please try again.",
                },
            )
        except Exception as exc:
            status = "internal"
            observability.log(
                logging.ERROR,
                "chat.turn_failed",
                exc=exc,
                route=ROUTE,
                code=status,
                member_id=member_id,
            )
            root.set_exc_info(type(exc), exc, exc.__traceback__)
            yield (
                "error",
                {
                    "code": "internal",
                    "message": "Something went wrong. Please try again.",
                },
            )
        agent_result["output"] = "".join(reply)
        agent_result["status"] = status

    observability.log(
        logging.INFO,
        "chat.turn_finished",
        route=ROUTE,
        status=status,
        duration_ms=round((time.monotonic() - started) * 1000),
        member_id=member_id,
    )


async def _run(deps: ChatDeps, session_id: str, token: str, message: str) -> AsyncIterator[Event]:
    history = await deps.store.recent_messages(session_id, HISTORY_LIMIT)
    messages: list[dict[str, Any]] = [
        {"role": item.role, "content": item.content}
        for item in select_history(history, HISTORY_LIMIT)
    ]
    messages.append({"role": "user", "content": message})
    new_records: list[tuple[str, Any]] = [("user", message)]

    input_tokens = 0
    output_tokens = 0
    tool_rounds = 0
    while True:
        result: LLMResult | None = None
        call_started = time.monotonic()
        first_token_at: float | None = None
        with tracer.trace("llm.call", service=observability.service_name()):
            async for item in deps.llm.stream_turn(
                system=SYSTEM_PROMPT, messages=messages, tools=TOOL_DEFINITIONS
            ):
                if isinstance(item, TextDelta):
                    if first_token_at is None:
                        first_token_at = time.monotonic()
                        observability.record_first_token(
                            deps.llm.model, (first_token_at - call_started) * 1000
                        )
                    yield "token", {"text": item.text}
                else:
                    result = item
        if result is None:
            raise TurnFailed("internal", "The assistant returned no response.")

        observability.record_llm_call(
            deps.llm.model,
            (time.monotonic() - call_started) * 1000,
            result.input_tokens,
            result.output_tokens,
        )
        input_tokens += result.input_tokens
        output_tokens += result.output_tokens
        messages.append({"role": "assistant", "content": result.content})
        new_records.append(("assistant", result.content))

        tool_uses = [block for block in result.content if block.get("type") == "tool_use"]
        if result.stop_reason == "max_tokens" and tool_uses:
            raise TurnFailed("internal", "The assistant's answer was cut off. Please try again.")
        if not tool_uses or result.stop_reason != "tool_use":
            await deps.store.append(session_id, new_records)
            yield (
                "done",
                {
                    "stopReason": result.stop_reason or "end_turn",
                    "usage": {"inputTokens": input_tokens, "outputTokens": output_tokens},
                },
            )
            return

        tool_rounds += 1
        if tool_rounds > MAX_TOOL_ITERATIONS:
            raise TurnFailed("internal", "The assistant needed too many steps. Please try again.")

        tool_results: list[dict[str, Any]] = []
        for block in tool_uses:
            name = block.get("name", "")
            yield "tool_call", {"name": name, "status": "started"}
            with (
                tracer.trace(
                    f"tool.{name}" if name in TOOLS_BY_NAME else "tool.unknown",
                    service=observability.service_name(),
                ),
                observability.llmobs_tool(name, block.get("input")) as tool_span,
            ):
                outcome = await execute_tool(name, block.get("input"), token, deps.upstream)
                tool_span["output"] = outcome.content
            yield "tool_call", {"name": name, "status": "completed" if outcome.ok else "failed"}
            observability.record_tool_call(name if name in TOOLS_BY_NAME else "unknown", outcome.ok)
            tool_results.append(
                {
                    "type": "tool_result",
                    "tool_use_id": block["id"],
                    "content": outcome.content,
                    "is_error": not outcome.ok,
                }
            )
        messages.append({"role": "user", "content": tool_results})
        new_records.append(("user", tool_results))
