from __future__ import annotations

import json
import logging
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

from datadog.dogstatsd import DogStatsd
from ddtrace import tracer
from ddtrace.llmobs import LLMObs

from app.config import Settings

LOGGER_NAME = "healthweb.chatbot"
_LOGGED_FIELDS = {"route", "status", "duration_ms", "member_id", "tool", "code", "model"}

_statsd: DogStatsd | None = None
_service = "healthweb-chatbot"


# Python has no verbose level; this one sits below DEBUG, like Serilog's Verbose in the .NET APIs.
VERBOSE = 5
logging.addLevelName(VERBOSE, "VERBOSE")

_LEVELS = {
    "verbose": VERBOSE,
    "trace": VERBOSE,
    "debug": logging.DEBUG,
    "info": logging.INFO,
    "information": logging.INFO,
    "warn": logging.WARNING,
    "warning": logging.WARNING,
    "error": logging.ERROR,
    "critical": logging.CRITICAL,
    "fatal": logging.CRITICAL,
}


def parse_level(value: str | None) -> int:
    """Reads LOG_LEVEL names; anything unknown means INFO."""
    return _LEVELS.get((value or "").strip().lower(), logging.INFO)


class _JsonFormatter(logging.Formatter):
    def __init__(self, service: str, env: str, version: str) -> None:
        super().__init__()
        self._service = service
        self._env = env
        self._version = version

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "message": record.getMessage(),
            "service": self._service,
            "env": self._env,
            "version": self._version,
        }
        # The tracer formats ids as log-trace correlation expects (128-bit hex trace id).
        if tracer.current_span() is not None:
            ids = tracer.get_log_correlation_context()
            payload["dd.trace_id"] = ids["dd.trace_id"]
            payload["dd.span_id"] = ids["dd.span_id"]
        for key, value in getattr(record, "fields", {}).items():
            if key in _LOGGED_FIELDS:
                payload[key] = value
        # error.kind, error.message and error.stack let Datadog group error logs in Error Tracking.
        if record.exc_info and record.exc_info[1] is not None:
            exc_type, exc, _ = record.exc_info
            payload["error.kind"] = exc_type.__name__ if exc_type else type(exc).__name__
            payload["error.message"] = str(exc)
            payload["error.stack"] = self.formatException(record.exc_info)
        return json.dumps(payload, separators=(",", ":"))


def configure(settings: Settings) -> None:
    global _statsd, _service
    _service = settings.dd_service

    logger = logging.getLogger(LOGGER_NAME)
    logger.setLevel(parse_level(settings.log_level))
    logger.propagate = False
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(
            _JsonFormatter(settings.dd_service, settings.dd_env, settings.dd_version)
        )
        logger.addHandler(handler)

    _statsd = DogStatsd(
        host=settings.dd_agent_host,
        port=settings.dd_dogstatsd_port,
        constant_tags=[f"service:{settings.dd_service}", f"env:{settings.dd_env}"],
    )


def log(level: int, message: str, *, exc: BaseException | None = None, **fields: Any) -> None:
    exc_info = (type(exc), exc, exc.__traceback__) if exc is not None else None
    logging.getLogger(LOGGER_NAME).log(level, message, exc_info=exc_info, extra={"fields": fields})


def service_name() -> str:
    return _service


def _metrics() -> DogStatsd:
    if _statsd is None:
        raise RuntimeError("observability.configure() must run before recording metrics")
    return _statsd


def record_llm_call(model: str, latency_ms: float, input_tokens: int, output_tokens: int) -> None:
    metrics = _metrics()
    tags = [f"model:{model}"]
    metrics.distribution("healthweb.chat.llm.latency_ms", latency_ms, tags=tags)
    metrics.increment("healthweb.chat.tokens.input", value=input_tokens, tags=tags)
    metrics.increment("healthweb.chat.tokens.output", value=output_tokens, tags=tags)


def record_first_token(model: str, latency_ms: float) -> None:
    _metrics().distribution("healthweb.chat.first_token_ms", latency_ms, tags=[f"model:{model}"])


def record_tool_call(tool: str, ok: bool) -> None:
    _metrics().increment(
        "healthweb.chat.tool_calls",
        tags=[f"tool:{tool}", f"result:{'ok' if ok else 'failed'}"],
    )


# LLM Observability (Agent Observability). Enabled in the cluster with DD_LLMOBS_ENABLED=1 under
# ddtrace-run; the Anthropic integration records the llm spans, these record the agent and tools.
# When LLM Observability is off (tests, local runs) these are no-ops.
@contextmanager
def llmobs_agent(session_id: str, user_input: str) -> Iterator[dict[str, Any]]:
    result: dict[str, Any] = {}
    if not LLMObs.enabled:
        yield result
        return
    with LLMObs.agent(name="healthweb-assistant", session_id=session_id) as span:
        try:
            yield result
        finally:
            LLMObs.annotate(
                span=span,
                input_data=user_input,
                output_data=result.get("output", ""),
                tags={"status": result.get("status", "ok")},
            )


@contextmanager
def llmobs_tool(name: str, arguments: Any) -> Iterator[dict[str, Any]]:
    result: dict[str, Any] = {}
    if not LLMObs.enabled:
        yield result
        return
    with LLMObs.tool(name=name) as span:
        try:
            yield result
        finally:
            LLMObs.annotate(span=span, input_data=arguments, output_data=result.get("output", ""))
