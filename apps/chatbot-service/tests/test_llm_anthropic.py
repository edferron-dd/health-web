from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import anthropic
import httpx
import pytest

from app.llm import AnthropicLLM, LLMError, LLMEvent, LLMResult, TextDelta
from app.tools import TOOL_DEFINITIONS


class _Block:
    def __init__(self, data: dict[str, Any]) -> None:
        self._data = data

    def model_dump(self, **_: Any) -> dict[str, Any]:
        return dict(self._data)


class _Stream:
    def __init__(
        self,
        deltas: list[str],
        final: Any = None,
        error: Exception | None = None,
    ) -> None:
        self._deltas = deltas
        self._final = final
        self._error = error

    async def __aenter__(self) -> _Stream:
        return self

    async def __aexit__(self, *exc_info: Any) -> bool:
        return False

    @property
    def text_stream(self) -> Any:
        return self._iterate()

    async def _iterate(self) -> Any:
        for delta in self._deltas:
            yield delta
        if self._error is not None:
            raise self._error

    async def get_final_message(self) -> Any:
        return self._final


class _Messages:
    def __init__(self, stream: _Stream | None = None, error: Exception | None = None) -> None:
        self.kwargs: dict[str, Any] = {}
        self._stream = stream
        self._error = error

    def stream(self, **kwargs: Any) -> _Stream:
        self.kwargs = kwargs
        if self._error is not None:
            raise self._error
        assert self._stream is not None
        return self._stream


def _llm(
    messages: _Messages, model: str = "model-from-env", max_tokens: int = 1024
) -> AnthropicLLM:
    return AnthropicLLM(SimpleNamespace(messages=messages), model=model, max_tokens=max_tokens)


def _final(content: list[dict[str, Any]], stop_reason: str = "end_turn") -> SimpleNamespace:
    return SimpleNamespace(
        content=[_Block(block) for block in content],
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=5, output_tokens=2),
    )


async def _collect(llm: AnthropicLLM) -> list[LLMEvent]:
    events: list[LLMEvent] = []
    async for event in llm.stream_turn(
        system="sys", messages=[{"role": "user", "content": "hi"}], tools=TOOL_DEFINITIONS
    ):
        events.append(event)
    return events


async def test_streams_text_deltas_then_final_result() -> None:
    messages = _Messages(_Stream(["Hel", "lo"], final=_final([{"type": "text", "text": "Hello"}])))
    events = await _collect(_llm(messages))

    assert events == [
        TextDelta("Hel"),
        TextDelta("lo"),
        LLMResult(
            content=[{"type": "text", "text": "Hello"}],
            stop_reason="end_turn",
            input_tokens=5,
            output_tokens=2,
        ),
    ]


async def test_request_uses_injected_model_and_eager_tool_streaming() -> None:
    messages = _Messages(_Stream([], final=_final([{"type": "text", "text": "ok"}])))
    await _collect(_llm(messages, model="model-from-env", max_tokens=321))

    kwargs = messages.kwargs
    assert kwargs["model"] == "model-from-env"
    assert kwargs["max_tokens"] == 321
    assert kwargs["system"] == "sys"
    assert "thinking" not in kwargs
    assert kwargs["tools"]
    assert all(tool["eager_input_streaming"] is True for tool in kwargs["tools"])


async def test_tool_use_blocks_are_preserved_for_the_next_turn() -> None:
    block = {"type": "tool_use", "id": "toolu_1", "name": "get_id_card", "input": {}}
    messages = _Messages(_Stream([], final=_final([block], stop_reason="tool_use")))
    events = await _collect(_llm(messages))

    assert events == [
        LLMResult(content=[block], stop_reason="tool_use", input_tokens=5, output_tokens=2)
    ]


def _connection_error() -> anthropic.APIConnectionError:
    return anthropic.APIConnectionError(
        request=httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    )


async def test_connection_failure_before_streaming_raises_llm_error() -> None:
    error = _connection_error()
    with pytest.raises(LLMError) as exc_info:
        await _collect(_llm(_Messages(error=error)))
    assert exc_info.value.__cause__ is error


async def test_connection_failure_mid_stream_raises_llm_error() -> None:
    error = _connection_error()
    messages = _Messages(_Stream(["partial"], error=error))
    with pytest.raises(LLMError) as exc_info:
        await _collect(_llm(messages))
    assert exc_info.value.__cause__ is error
