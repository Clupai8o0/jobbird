import os
from datetime import datetime
from typing import Optional, Callable, Any
from pydantic import BaseModel
import httpx
import json

from jobbird.config import Settings
from jobbird.llm import LLMNotConfigured, call_with_tools
from jobbird.runtime_config import FeatureName, RuntimeConfig


def _base_url() -> str:
    """Loopback URL used by chat tools to call the running jobbird server.

    Defaults match `JOBBIRD_PORT` (8002 fallback) so a single env var keeps
    server + in-process tool clients in sync.
    """
    explicit = os.environ.get("JOBBIRD_BASE_URL")
    if explicit:
        return explicit.rstrip("/")
    port = os.environ.get("JOBBIRD_PORT", "8002")
    return f"http://127.0.0.1:{port}"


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
        self._RATE_LIMIT = 30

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
        """Generic tool definitions: name / description / input_schema.

        Provider adapters in :mod:`jobbird.llm` translate this shape to each
        vendor's native format (Anthropic custom tool, OpenAI function tool,
        Gemini function_declarations, Ollama function tools).
        """
        return [
            {
                "name": tool.name,
                "description": tool.description,
                "input_schema": tool.input_schema,
            }
            for tool in self.tools.values()
        ]

    def get_tool(self, name: str) -> Optional[ToolDefinition]:
        """Retrieve a tool definition by name."""
        return self.tools.get(name)


async def execute_tool(
    tool_name: str,
    args: dict,
    settings: Settings
) -> Any:
    """
    Execute a tool by calling the corresponding API endpoint.
    Returns the result from the API.
    """

    if tool_name == "query_briefs":
        # Call GET /api/briefs with filters
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/briefs",
                params=params
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "query_tracker":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/tracker",
                params=params
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "get_brief_summary":
        date = args.get("date", "")
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/briefs/summary",
                params={"date": date} if date else {}
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "get_application_details":
        app_id = args.get("application_id")
        if not app_id:
            raise ValueError("application_id is required")
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/tracker/{app_id}"
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "update_application":
        app_id = args.get("application_id")
        if not app_id:
            raise ValueError("application_id is required")

        payload = {}
        if "status" in args:
            payload["status"] = args["status"]
        if "notes" in args:
            payload["notes"] = args["notes"]

        async with httpx.AsyncClient() as client:
            response = await client.patch(
                f"{_base_url()}/api/tracker/{app_id}",
                json=payload
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "delete_application":
        app_id = args.get("application_id")
        if not app_id:
            raise ValueError("application_id is required")

        async with httpx.AsyncClient() as client:
            response = await client.delete(
                f"{_base_url()}/api/tracker/{app_id}"
            )
            response.raise_for_status()
            return {"status": "deleted", "id": app_id}

    elif tool_name == "get_config":
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/config"
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "get_pipeline_stats":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{_base_url()}/api/tracker/stats",
                params=params
            )
            response.raise_for_status()
            return response.json()

    else:
        raise ValueError(f"Unknown tool: {tool_name}")


async def call_claude(
    session: ChatSession,
    user_message: str,
    registry: ToolRegistry,
    settings: Settings,
    config: RuntimeConfig | None = None,
) -> str:
    """Run the chat tool-calling loop against the user's chosen provider.

    Kept named ``call_claude`` for backwards-compatibility — the function
    dispatches via :mod:`jobbird.llm` to Anthropic, OpenAI, Gemini, or Ollama
    depending on the ``chat`` feature setting in the runtime config.

    Wraps the rate-limit gate around the generic tool-handler so any provider
    benefits from the same 30-calls-per-session cap.
    """
    session.add_message("user", user_message)
    tools = registry.get_definitions()
    messages = session.get_messages_for_claude()

    async def handler(tool_name: str, tool_args: dict) -> str:
        if not session.increment_tool_calls(1):
            return "Rate limit exceeded: 30 tool calls per session. Please refresh the page to continue."
        result = await execute_tool(tool_name, tool_args, settings)
        return json.dumps(result)

    try:
        final_text, updated_messages = await call_with_tools(
            messages=messages,
            tools=tools,
            tool_handler=handler,
            feature=FeatureName.chat,
            config=config,
            max_tokens=2048,
        )
    except LLMNotConfigured as exc:
        raise ValueError(str(exc))

    # call_with_tools appended turns to the messages list in place — sync the
    # session's view so subsequent turns see the tool-use history.
    session.messages = [Message(role=m["role"], content=m["content"]) for m in updated_messages]
    return final_text
