from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass


class ConfigError(RuntimeError):
    pass


def _flag(env: Mapping[str, str], name: str, default: bool) -> bool:
    raw = env.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _required(env: Mapping[str, str], name: str) -> str:
    value = env.get(name, "").strip()
    if not value:
        raise ConfigError(f"{name} is required")
    return value


@dataclass(frozen=True)
class Settings:
    jwt_signing_key: str
    jwt_issuer: str
    jwt_audience: str
    anthropic_api_key: str
    anthropic_model: str
    anthropic_max_tokens: int
    member_api_url: str
    provider_api_url: str
    sql_odbc_connection_string: str
    session_store: str
    mock_llm: bool
    mock_apis: bool
    upstream_timeout_seconds: float
    dd_service: str
    dd_env: str
    dd_version: str
    dd_agent_host: str
    dd_dogstatsd_port: int
    # LOG_LEVEL: verbose (or trace), debug, info, warning, error. Default info.
    log_level: str = "info"

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if env is None else env
        mock_llm = _flag(env, "MOCK_LLM", False)
        mock_apis = _flag(env, "MOCK_APIS", False)
        session_store = env.get("SESSION_STORE", "sql").strip().lower()
        if session_store not in {"sql", "memory"}:
            raise ConfigError("SESSION_STORE must be 'sql' or 'memory'")

        jwt_key = _required(env, "JWT_SIGNING_KEY")
        if len(jwt_key) < 32:
            raise ConfigError("JWT_SIGNING_KEY must be at least 32 characters")

        api_key = env.get("ANTHROPIC_API_KEY", "").strip()
        model = env.get("ANTHROPIC_MODEL", "").strip()
        if not mock_llm:
            if not api_key:
                raise ConfigError("ANTHROPIC_API_KEY is required unless MOCK_LLM=true")
            if not model:
                raise ConfigError("ANTHROPIC_MODEL is required unless MOCK_LLM=true")

        sql = env.get("SQL_ODBC_CONNECTION_STRING", "").strip()
        if session_store == "sql" and not sql:
            raise ConfigError("SQL_ODBC_CONNECTION_STRING is required when SESSION_STORE=sql")

        return cls(
            jwt_signing_key=jwt_key,
            jwt_issuer=env.get("JWT_ISSUER", "healthweb-demo"),
            jwt_audience=env.get("JWT_AUDIENCE", "healthweb-demo"),
            anthropic_api_key=api_key,
            anthropic_model=model or "mock",
            anthropic_max_tokens=int(env.get("ANTHROPIC_MAX_TOKENS", "8192")),
            member_api_url=env.get("MEMBER_API_URL", "http://localhost:8081").rstrip("/"),
            provider_api_url=env.get("PROVIDER_API_URL", "http://localhost:8082").rstrip("/"),
            sql_odbc_connection_string=sql,
            session_store=session_store,
            mock_llm=mock_llm,
            mock_apis=mock_apis,
            upstream_timeout_seconds=float(env.get("UPSTREAM_TIMEOUT_SECONDS", "5")),
            dd_service=env.get("DD_SERVICE", "healthweb-chatbot"),
            dd_env=env.get("DD_ENV", "dev"),
            dd_version=env.get("DD_VERSION", "0.1.0"),
            dd_agent_host=env.get("DD_AGENT_HOST", "127.0.0.1"),
            dd_dogstatsd_port=int(env.get("DD_DOGSTATSD_PORT", "8125")),
            log_level=env.get("LOG_LEVEL", "info").strip().lower() or "info",
        )
