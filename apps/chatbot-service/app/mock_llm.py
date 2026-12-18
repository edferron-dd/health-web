from __future__ import annotations

import json
import re
import uuid
from collections.abc import AsyncIterator
from typing import Any

from app.llm import LLMEvent, LLMResult, TextDelta

_ZIP = re.compile(r"\b(\d{5})\b")
_CONFIRM = re.compile(r"\b(yes|yep|confirm|go ahead|please do)\b")
_ENROLL_INTENT = ("10k", "sign me up")


def _plain_user_texts(messages: list[dict[str, Any]]) -> list[str]:
    texts: list[str] = []
    for message in messages:
        if message["role"] != "user":
            continue
        content = message["content"]
        if isinstance(content, str):
            texts.append(content)
    return texts


def _pending_tool_result(
    messages: list[dict[str, Any]],
) -> tuple[str | None, dict[str, Any]] | None:
    last = messages[-1]
    if last["role"] != "user" or isinstance(last["content"], str):
        return None
    result_blocks = [b for b in last["content"] if b.get("type") == "tool_result"]
    if not result_blocks:
        return None
    tool_use_id = result_blocks[0]["tool_use_id"]
    name = None
    for message in messages:
        if message["role"] != "assistant" or isinstance(message["content"], str):
            continue
        for block in message["content"]:
            if block.get("type") == "tool_use" and block.get("id") == tool_use_id:
                name = block["name"]
    return name, json.loads(result_blocks[0]["content"])


def _summarize(name: str | None, data: dict[str, Any]) -> str:
    if "error" in data:
        return "I couldn't get that information right now. Please try again in a moment."
    if name == "get_id_card":
        return (
            f"Your member number is {data['memberNumber']}. You're on {data['planName']} "
            f"with group number {data['groupNumber']}. Your RX BIN is {data['rxBin']}."
        )
    if name == "get_member_profile":
        return f"You're enrolled in {data['plan']['name']} as member {data['memberNumber']}."
    if name == "search_providers":
        items = data["items"]
        if not items:
            return "I didn't find any matching providers near that ZIP code."
        first = items[0]
        return (
            f"I found {data['total']} providers. The closest is {first['name']} "
            f"at {first['distanceMiles']} miles."
        )
    if name == "list_wellness_programs":
        names = ", ".join(p["name"] for p in data)
        return f"Available wellness programs: {names}."
    if name == "enroll_in_wellness_program":
        return f"You're enrolled in {data['programName']}. Good luck!"
    return "Here is what I found."


def _decide_tool_use(texts: list[str]) -> tuple[str, dict[str, Any]] | None:
    current = texts[-1].lower() if texts else ""
    previous = texts[-2].lower() if len(texts) > 1 else ""
    if "id card" in current:
        return "get_id_card", {}
    if "dentist" in current:
        zip_match = _ZIP.search(current)
        zip_code = zip_match.group(1) if zip_match else "55374"
        return "search_providers", {"type": "dentist", "zip": zip_code}
    if _CONFIRM.search(current) and any(k in previous for k in _ENROLL_INTENT):
        return "enroll_in_wellness_program", {"programId": 3}
    if any(k in current for k in _ENROLL_INTENT):
        return None
    if "wellness" in current or "program" in current:
        return "list_wellness_programs", {}
    return None


def _text_for(texts: list[str]) -> str:
    current = texts[-1].lower() if texts else ""
    if any(k in current for k in _ENROLL_INTENT):
        return (
            "Would you like me to enroll you in the Walk 10K Challenge? "
            "Please reply yes to confirm."
        )
    return "I can help with your ID card, provider search, and wellness programs."


def _estimate_tokens(messages: list[dict[str, Any]]) -> int:
    return max(1, sum(len(str(m["content"])) for m in messages) // 4)


class MockLLM:
    model = "mock"

    async def stream_turn(
        self,
        *,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> AsyncIterator[LLMEvent]:
        pending = _pending_tool_result(messages)
        if pending is not None:
            name, data = pending
            async for event in self._emit_text(_summarize(name, data), messages):
                yield event
            return

        texts = _plain_user_texts(messages)
        decision = _decide_tool_use(texts)
        if decision is None:
            async for event in self._emit_text(_text_for(texts), messages):
                yield event
            return

        name, tool_input = decision
        yield LLMResult(
            content=[
                {
                    "type": "tool_use",
                    "id": f"toolu_mock_{uuid.uuid4().hex[:12]}",
                    "name": name,
                    "input": tool_input,
                }
            ],
            stop_reason="tool_use",
            input_tokens=_estimate_tokens(messages),
            output_tokens=10,
        )

    async def _emit_text(
        self, text: str, messages: list[dict[str, Any]]
    ) -> AsyncIterator[LLMEvent]:
        pieces = text.split(" ")
        for index, piece in enumerate(pieces):
            yield TextDelta(piece if index == len(pieces) - 1 else piece + " ")
        yield LLMResult(
            content=[{"type": "text", "text": text}],
            stop_reason="end_turn",
            input_tokens=_estimate_tokens(messages),
            output_tokens=len(pieces),
        )
