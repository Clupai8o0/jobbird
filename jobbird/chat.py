from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class Message(BaseModel):
    """Single message in conversation."""
    role: str  # "user" or "assistant"
    content: str


class ChatSession:
    """Manages a single chat session state."""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.messages: list[Message] = []
        self.tool_call_count: int = 0
        self.created_at: datetime = datetime.now()
        self._RATE_LIMIT = 29

    def add_message(self, role: str, content: str) -> None:
        """Add a message to the conversation."""
        self.messages.append(Message(role=role, content=content))

    def increment_tool_calls(self, count: int = 1) -> bool:
        """
        Increment tool call counter. Returns True if within limit, False if would exceed.
        Does NOT increment if it would exceed the limit.
        """
        if self.tool_call_count + count > self._RATE_LIMIT:
            return False
        self.tool_call_count += count
        return True

    def get_messages_for_claude(self) -> list[dict]:
        """Convert messages to Claude API format."""
        return [{"role": msg.role, "content": msg.content} for msg in self.messages]
