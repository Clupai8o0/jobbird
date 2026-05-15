from datetime import datetime
from typing import Optional, Callable, Any
from pydantic import BaseModel
import httpx
import json
from anthropic import Anthropic
from jobbird.config import Settings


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
                "type": "custom",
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
                "http://localhost:8001/api/briefs",
                params=params
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "query_tracker":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                "http://localhost:8001/api/tracker",
                params=params
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "get_brief_summary":
        date = args.get("date", "")
        async with httpx.AsyncClient() as client:
            response = await client.get(
                "http://localhost:8001/api/briefs/summary",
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
                f"http://localhost:8001/api/tracker/{app_id}"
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
                f"http://localhost:8001/api/tracker/{app_id}",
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
                f"http://localhost:8001/api/tracker/{app_id}"
            )
            response.raise_for_status()
            return {"status": "deleted", "id": app_id}

    elif tool_name == "get_config":
        async with httpx.AsyncClient() as client:
            response = await client.get(
                "http://localhost:8001/api/config"
            )
            response.raise_for_status()
            return response.json()

    elif tool_name == "get_pipeline_stats":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                "http://localhost:8001/api/tracker/stats",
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
    settings: Settings
) -> str:
    """
    Send a user message to Claude, handle tool calling loop, return response.

    Implements the tool-calling loop:
    1. Add user message to session
    2. Send to Claude with tool definitions
    3. If Claude calls a tool:
       - Execute the tool
       - Send results back to Claude
       - Go back to step 2
    4. If Claude stops with text (not tools):
       - Extract final response
       - Add to session
       - Return to caller
    """

    if not settings.anthropic_api_key:
        raise ValueError("ANTHROPIC_API_KEY not set in environment")

    # Add user message to session
    session.add_message("user", user_message)

    # Initialize Anthropic client
    client = Anthropic(api_key=settings.anthropic_api_key)

    # Get messages in Claude format
    messages = session.get_messages_for_claude()

    # Get tool definitions
    tools = registry.get_definitions()

    # Call Claude with tools
    response = client.messages.create(
        model=settings.claude_model,
        max_tokens=2048,
        tools=tools,
        messages=messages,
    )

    # Handle tool calling loop
    while response.stop_reason == "tool_use":
        # Extract tool use blocks from response.content
        tool_use_blocks = [block for block in response.content if block.type == "tool_use"]

        # Add assistant response to session as JSON representation
        assistant_content_for_session = json.dumps([{
            "type": block.type,
            "id": getattr(block, "id", None),
            "name": getattr(block, "name", None),
            "input": getattr(block, "input", None),
        } if block.type == "tool_use" else {"type": "text", "text": block.text}
            for block in response.content], default=str)
        session.add_message("assistant", assistant_content_for_session)

        # Execute each tool call and collect results
        tool_results = []
        for tool_use in tool_use_blocks:
            tool_name = tool_use.name
            tool_args = tool_use.input

            try:
                # Check rate limit before executing
                if not session.increment_tool_calls(1):
                    result_text = "Rate limit exceeded: 30 tool calls per session. Please refresh the page to continue."
                    tool_results.append({
                        "type": "tool_result",
                        "tool_use_id": tool_use.id,
                        "content": result_text,
                    })
                    continue

                # Execute the tool
                result = await execute_tool(tool_name, tool_args, settings)
                result_text = json.dumps(result)

            except Exception as e:
                result_text = f"Error executing {tool_name}: {str(e)}"

            tool_results.append({
                "type": "tool_result",
                "tool_use_id": tool_use.id,
                "content": result_text,
            })

        # Add tool results to messages (as user message with tool results)
        session.add_message("user", json.dumps(tool_results))

        # Call Claude again with tool results
        messages = session.get_messages_for_claude()
        response = client.messages.create(
            model=settings.claude_model,
            max_tokens=2048,
            tools=tools,
            messages=messages,
        )

    # Extract final text response
    final_text = ""
    for block in response.content:
        if hasattr(block, "text"):
            final_text += block.text

    # Add assistant final response to session
    session.add_message("assistant", final_text)

    return final_text
