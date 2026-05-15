from datetime import datetime
from typing import Optional, Callable, Any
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


class ToolDefinition(BaseModel):
    """Definition of a tool Claude can call."""
    name: str
    description: str
    input_schema: dict  # JSON schema for tool inputs
    handler: Optional[Callable] = None  # The function to execute


class ToolRegistry:
    """Registry of tools available to Claude."""

    def __init__(self):
        self.tools: dict[str, ToolDefinition] = {}
        self._register_tools()

    def _register_tools(self):
        """Register all available tools."""
        # query_briefs
        self.tools["query_briefs"] = ToolDefinition(
            name="query_briefs",
            description="Query job briefs by filters. Returns list of job objects.",
            input_schema={
                "type": "object",
                "properties": {
                    "date": {"type": "string", "description": "Optional date (YYYY-MM-DD)"},
                    "company": {"type": "string", "description": "Filter by company name"},
                    "title": {"type": "string", "description": "Filter by job title"},
                    "role_type": {"type": "string", "enum": ["grad", "internship", "event"], "description": "Role type"},
                    "keywords": {"type": "string", "description": "Search keywords"},
                    "limit": {"type": "integer", "default": 20, "description": "Max results"},
                },
                "required": [],
            }
        )

        # query_tracker
        self.tools["query_tracker"] = ToolDefinition(
            name="query_tracker",
            description="Search application tracker by status or company.",
            input_schema={
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["saved", "applied", "interview", "offer", "rejected", "withdrawn"]},
                    "company": {"type": "string"},
                    "date_from": {"type": "string", "description": "Start date (YYYY-MM-DD)"},
                    "date_to": {"type": "string", "description": "End date (YYYY-MM-DD)"},
                    "limit": {"type": "integer", "default": 20},
                },
                "required": [],
            }
        )

        # get_brief_summary
        self.tools["get_brief_summary"] = ToolDefinition(
            name="get_brief_summary",
            description="Get metadata and stats for a brief (by date or today).",
            input_schema={
                "type": "object",
                "properties": {
                    "date": {"type": "string", "description": "Date (YYYY-MM-DD), defaults to today"},
                },
                "required": [],
            }
        )

        # get_application_details
        self.tools["get_application_details"] = ToolDefinition(
            name="get_application_details",
            description="Get full record for a single application.",
            input_schema={
                "type": "object",
                "properties": {
                    "application_id": {"type": "string"},
                },
                "required": ["application_id"],
            }
        )

        # update_application
        self.tools["update_application"] = ToolDefinition(
            name="update_application",
            description="Update application status or notes.",
            input_schema={
                "type": "object",
                "properties": {
                    "application_id": {"type": "string"},
                    "status": {"type": "string", "enum": ["saved", "applied", "interview", "offer", "rejected", "withdrawn"]},
                    "notes": {"type": "string"},
                },
                "required": ["application_id"],
            }
        )

        # delete_application
        self.tools["delete_application"] = ToolDefinition(
            name="delete_application",
            description="Remove an application from tracker.",
            input_schema={
                "type": "object",
                "properties": {
                    "application_id": {"type": "string"},
                },
                "required": ["application_id"],
            }
        )

        # get_config
        self.tools["get_config"] = ToolDefinition(
            name="get_config",
            description="Read current runtime configuration.",
            input_schema={
                "type": "object",
                "properties": {},
                "required": [],
            }
        )

        # get_pipeline_stats
        self.tools["get_pipeline_stats"] = ToolDefinition(
            name="get_pipeline_stats",
            description="Get aggregated pipeline metrics (counts, conversion rates, etc).",
            input_schema={
                "type": "object",
                "properties": {
                    "start_date": {"type": "string", "description": "Start date (YYYY-MM-DD)"},
                    "end_date": {"type": "string", "description": "End date (YYYY-MM-DD)"},
                },
                "required": [],
            }
        )

    def get_definitions(self) -> list[dict]:
        """Return tool definitions in Claude API format."""
        return [
            {
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.input_schema,
                }
            }
            for tool in self.tools.values()
        ]

    def get_tool(self, name: str) -> Optional[ToolDefinition]:
        """Retrieve a tool definition by name."""
        return self.tools.get(name)
