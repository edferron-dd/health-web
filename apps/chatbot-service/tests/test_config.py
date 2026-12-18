from __future__ import annotations

import pytest

from app.config import ConfigError, Settings
from tests.conftest import make_settings


def test_defaults_for_offline_mode() -> None:
    settings = make_settings()
    assert settings.mock_llm is True
    assert settings.mock_apis is True
    assert settings.anthropic_model == "mock"
    assert settings.jwt_issuer == "healthweb-demo"
    assert settings.jwt_audience == "healthweb-demo"


def test_jwt_key_is_required() -> None:
    with pytest.raises(ConfigError, match="JWT_SIGNING_KEY"):
        Settings.from_env({"MOCK_LLM": "true", "MOCK_APIS": "true", "SESSION_STORE": "memory"})


def test_jwt_key_must_be_at_least_32_characters() -> None:
    with pytest.raises(ConfigError, match="at least 32"):
        make_settings(JWT_SIGNING_KEY="too-short")


def test_live_mode_requires_api_key_and_model() -> None:
    with pytest.raises(ConfigError, match="ANTHROPIC_API_KEY"):
        make_settings(MOCK_LLM="false", ANTHROPIC_MODEL="claude-opus-5")
    with pytest.raises(ConfigError, match="ANTHROPIC_MODEL"):
        make_settings(MOCK_LLM="false", ANTHROPIC_API_KEY="sk-ant-test")


def test_live_mode_reads_model_from_environment() -> None:
    settings = make_settings(
        MOCK_LLM="false", ANTHROPIC_API_KEY="sk-ant-test", ANTHROPIC_MODEL="some-model-id"
    )
    assert settings.anthropic_model == "some-model-id"
    assert settings.mock_llm is False


def test_session_store_must_be_known_value() -> None:
    with pytest.raises(ConfigError, match="SESSION_STORE"):
        make_settings(SESSION_STORE="redis")


def test_sql_store_requires_connection_string() -> None:
    with pytest.raises(ConfigError, match="SQL_ODBC_CONNECTION_STRING"):
        make_settings(SESSION_STORE="sql")
