from __future__ import annotations

from dataclasses import dataclass

import anthropic

from app.chat import ChatDeps
from app.config import Settings
from app.llm import AnthropicLLM
from app.mock_llm import MockLLM
from app.store import MemorySessionStore, SessionStore
from app.store_sql import SqlSessionStore
from app.upstream import HttpUpstream, MockUpstream, Upstream


@dataclass
class Container:
    deps: ChatDeps
    store: SessionStore
    upstream: Upstream


def build_container(settings: Settings) -> Container:
    store: SessionStore
    if settings.session_store == "sql":
        store = SqlSessionStore(settings.sql_odbc_connection_string)
    else:
        store = MemorySessionStore()

    upstream: Upstream
    if settings.mock_apis:
        upstream = MockUpstream()
    else:
        upstream = HttpUpstream(
            settings.member_api_url,
            settings.provider_api_url,
            settings.upstream_timeout_seconds,
        )

    if settings.mock_llm:
        llm = MockLLM()
    else:
        client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key, max_retries=2)
        llm = AnthropicLLM(client, settings.anthropic_model, settings.anthropic_max_tokens)

    return Container(
        deps=ChatDeps(llm=llm, upstream=upstream, store=store),
        store=store,
        upstream=upstream,
    )
