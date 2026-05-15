import pytest
from datetime import datetime
from jobbird.chat import ChatSession, Message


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
