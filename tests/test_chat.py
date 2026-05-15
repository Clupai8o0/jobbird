import pytest
from datetime import datetime
from unittest.mock import patch, MagicMock, AsyncMock
from jobbird.chat import ChatSession, Message, ToolRegistry, ToolDefinition, execute_tool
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
    tool_names = [t["function"]["name"] for t in definitions]
    assert "query_briefs" in tool_names
    assert "query_tracker" in tool_names
    assert "update_application" in tool_names


def test_tool_definition_structure():
    """Each tool definition has required fields for Claude."""
    registry = ToolRegistry()
    definitions = registry.get_definitions()

    for tool_def in definitions:
        assert "type" in tool_def
        assert tool_def["type"] == "function"
        assert "function" in tool_def
        func = tool_def["function"]
        assert "name" in func
        assert "description" in func
        assert "parameters" in func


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
