import pytest
import os
import json
from datetime import datetime
from unittest.mock import patch, MagicMock, AsyncMock
from jobbird.chat import ChatSession, Message, ToolRegistry, ToolDefinition, execute_tool, call_claude
from jobbird.config import Settings


def test_chat_session_creation():
    """ChatSession initializes with empty messages."""
    session = ChatSession(session_id="test-123")
    assert session.session_id == "test-123"
    assert session.messages == []
    assert session.tool_call_count == 0
    assert isinstance(session.created_at, datetime)


def test_add_message():
    """add_message appends to messages list."""
    session = ChatSession(session_id="test-123")
    session.add_message("user", "hello")
    assert len(session.messages) == 1
    assert session.messages[0].role == "user"
    assert session.messages[0].content == "hello"


def test_increment_tool_calls_under_limit():
    """increment_tool_calls returns True if under 30."""
    session = ChatSession(session_id="test-123")
    result = session.increment_tool_calls(1)
    assert result is True
    assert session.tool_call_count == 1


def test_increment_tool_calls_at_limit():
    """increment_tool_calls returns False if reaches 30."""
    session = ChatSession(session_id="test-123")
    session.tool_call_count = 29
    result = session.increment_tool_calls(2)
    assert result is False
    assert session.tool_call_count == 29  # unchanged


def test_increment_tool_calls_partial_batch():
    """increment_tool_calls handles batch increments correctly."""
    session = ChatSession(session_id="test-123")
    session.tool_call_count = 28
    result = session.increment_tool_calls(1)
    assert result is True
    assert session.tool_call_count == 29
    result = session.increment_tool_calls(1)
    assert result is False


def test_tool_registry_get_definitions():
    """ToolRegistry returns valid tool definitions for Claude API."""
    registry = ToolRegistry()
    definitions = registry.get_definitions()

    assert len(definitions) == 8
    tool_names = [t["name"] for t in definitions]
    assert "query_briefs" in tool_names
    assert "query_tracker" in tool_names
    assert "update_application" in tool_names


def test_tool_definition_structure():
    """Each tool definition exposes the generic shape that llm.py adapts per provider."""
    registry = ToolRegistry()
    definitions = registry.get_definitions()

    for tool_def in definitions:
        assert "name" in tool_def
        assert "description" in tool_def
        assert "input_schema" in tool_def


@pytest.mark.asyncio
async def test_execute_tool_query_briefs_calls_api():
    """execute_tool calls the briefs API endpoint."""
    settings = Settings()

    # Mock httpx to intercept API calls
    mock_response = MagicMock()
    mock_response.json.return_value = [
        {"id": "1", "company": "Seek", "title": "SWE Grad", "role_type": "grad"}
    ]

    with patch("jobbird.chat.httpx.AsyncClient") as mock_client_class:
        mock_client = AsyncMock()
        mock_client_class.return_value.__aenter__.return_value = mock_client
        mock_client.get.return_value = mock_response

        result = await execute_tool(
            "query_briefs",
            {"role_type": "grad", "limit": 10},
            settings
        )

        assert isinstance(result, list)
        assert len(result) > 0
        assert result[0]["company"] == "Seek"


@pytest.mark.asyncio
async def test_execute_tool_query_tracker_calls_api():
    """execute_tool calls the tracker API endpoint."""
    settings = Settings()

    mock_response = MagicMock()
    mock_response.json.return_value = [
        {"id": "abc123", "company": "Google", "status": "applied"}
    ]

    with patch("jobbird.chat.httpx.AsyncClient") as mock_client_class:
        mock_client = AsyncMock()
        mock_client_class.return_value.__aenter__.return_value = mock_client
        mock_client.get.return_value = mock_response

        result = await execute_tool(
            "query_tracker",
            {"status": "applied"},
            settings
        )

        assert isinstance(result, list)
        assert len(result) > 0
        assert result[0]["status"] == "applied"


def test_execute_tool_invalid_tool_raises_error():
    """execute_tool raises ValueError for unknown tool."""
    settings = Settings()

    with pytest.raises(ValueError, match="Unknown tool"):
        # Note: This is synchronous since it raises before making async calls
        try:
            import asyncio
            asyncio.run(execute_tool("unknown_tool", {}, settings))
        except ValueError as e:
            raise


@pytest.mark.asyncio
async def test_call_claude_with_no_tools():
    """call_claude returns response when Claude makes no tool calls."""
    settings = Settings()
    # Skip if ANTHROPIC_API_KEY not set
    if not settings.anthropic_api_key:
        pytest.skip("ANTHROPIC_API_KEY not set")

    session = ChatSession("test-123")
    registry = ToolRegistry()

    # This will make a real API call to Claude
    response = await call_claude(
        session=session,
        user_message="Say hello in one sentence",
        registry=registry,
        settings=settings
    )

    assert isinstance(response, str)
    assert len(response) > 0
    assert "hello" in response.lower() or "hi" in response.lower()


@pytest.mark.asyncio
async def test_call_claude_adds_messages_to_session():
    """call_claude adds user and assistant messages to session."""
    settings = Settings()
    if not settings.anthropic_api_key:
        pytest.skip("ANTHROPIC_API_KEY not set")

    session = ChatSession("test-123")
    registry = ToolRegistry()

    initial_count = len(session.messages)

    await call_claude(
        session=session,
        user_message="hello",
        registry=registry,
        settings=settings
    )

    # Should have added user message + assistant response
    assert len(session.messages) > initial_count
    assert session.messages[0].role == "user"
    assert session.messages[0].content == "hello"
    # At least one assistant message
    assert any(msg.role == "assistant" for msg in session.messages)


@pytest.mark.asyncio
async def test_call_claude_raises_without_api_key(monkeypatch):
    """call_claude raises ValueError when the active provider has no credentials."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    settings = Settings()
    settings.anthropic_api_key = None

    session = ChatSession("test-123")
    registry = ToolRegistry()

    # Force the resolver to consult a fresh RuntimeConfig with empty credentials
    # rather than the user's persisted runtime_config.json.
    from jobbird.runtime_config import RuntimeConfig

    with pytest.raises(ValueError, match="not configured"):
        await call_claude(
            session=session,
            user_message="hello",
            registry=registry,
            settings=settings,
            config=RuntimeConfig(),
        )
