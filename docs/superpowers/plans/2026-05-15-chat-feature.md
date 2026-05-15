# Chat Feature Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a Claude-powered chat interface on `/chat` page where users ask natural language questions about jobs, applications, and pipeline data. Claude executes tool calls to query/mutate data and synthesizes responses.

**Architecture:** Backend `jobbird/chat.py` manages ChatSession state and orchestrates Claude API calls with tool definitions. Each tool maps to an existing API endpoint. Frontend captures user input, calls `/api/chat` endpoint, displays Claude responses with optional tool call details.

**Tech Stack:** 
- Backend: Python, Anthropic SDK, Pydantic
- Frontend: Next.js, TypeScript, Tailwind CSS
- No new external dependencies

---

## File Structure

### Backend

- **Create:** `jobbird/chat.py` — ChatSession class, ToolRegistry, call_claude(), execute_tool()
- **Modify:** `jobbird/server.py` — add POST /api/chat endpoint
- **Create:** `tests/test_chat.py` — unit tests for chat module

### Frontend

- **Create:** `ui/app/chat/page.tsx` — main chat page component
- **Modify:** `ui/lib/api.ts` — add chat API client function
- **Create:** `ui/components/chat/ChatContainer.tsx` — main chat wrapper
- **Create:** `ui/components/chat/MessageList.tsx` — display messages
- **Create:** `ui/components/chat/InputBox.tsx` — text input + send button
- **Create:** `ui/components/chat/ToolCallDisplay.tsx` — show which tools Claude called
- **Create:** `ui/components/chat/RateLimitIndicator.tsx` — show remaining calls
- **Modify:** `ui/app/layout.tsx` — add Chat to sidebar navigation

---

## Tasks

### Task 1: Create ChatSession Class

**Files:**
- Create: `jobbird/chat.py`
- Create: `tests/test_chat.py`

- [ ] **Step 1: Write failing test for ChatSession**

Create `tests/test_chat.py`:

```python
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
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd /Users/clupa/Documents/projects/automations/job-brief
pytest tests/test_chat.py::test_chat_session_creation -v
```

Expected output: FAILED — `ModuleNotFoundError: No module named 'jobbird.chat'`

- [ ] **Step 3: Implement ChatSession class**

Create `jobbird/chat.py`:

```python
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
pytest tests/test_chat.py::test_chat_session_creation tests/test_chat.py::test_add_message tests/test_chat.py::test_increment_tool_calls_under_limit tests/test_chat.py::test_increment_tool_calls_at_limit tests/test_chat.py::test_increment_tool_calls_partial_batch -v
```

Expected output: 5 PASSED

- [ ] **Step 5: Commit**

```bash
cd /Users/clupa/Documents/projects/automations/job-brief
git add jobbird/chat.py tests/test_chat.py
git commit -m "feat: add ChatSession class with rate limiting"
```

---

### Task 2: Create ToolRegistry and Tool Definitions

**Files:**
- Modify: `jobbird/chat.py`
- Modify: `tests/test_chat.py`

- [ ] **Step 1: Write failing test for ToolRegistry**

Add to `tests/test_chat.py`:

```python
from jobbird.chat import ToolRegistry, ToolDefinition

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
    """Each tool definition has required fields for Claude."""
    registry = ToolRegistry()
    definitions = registry.get_definitions()
    
    for tool_def in definitions:
        assert "name" in tool_def
        assert "description" in tool_def
        assert "input_schema" in tool_def
        assert "type" in tool_def
        assert tool_def["type"] == "function"
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
pytest tests/test_chat.py::test_tool_registry_get_definitions -v
```

Expected output: FAILED — `ImportError: cannot import name 'ToolRegistry'`

- [ ] **Step 3: Implement ToolRegistry and ToolDefinition**

Add to `jobbird/chat.py`:

```python
from typing import Callable, Any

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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
pytest tests/test_chat.py::test_tool_registry_get_definitions tests/test_chat.py::test_tool_definition_structure -v
```

Expected output: 2 PASSED

- [ ] **Step 5: Commit**

```bash
git add jobbird/chat.py tests/test_chat.py
git commit -m "feat: add ToolRegistry with 8 tool definitions"
```

---

### Task 3: Implement execute_tool Function

**Files:**
- Modify: `jobbird/chat.py`
- Modify: `tests/test_chat.py`
- Modify: `jobbird/server.py` (to access API endpoints in tests)

- [ ] **Step 1: Write failing test for execute_tool**

Add to `tests/test_chat.py`:

```python
from jobbird.chat import execute_tool
from jobbird.config import Settings
from unittest.mock import patch, MagicMock

def test_execute_tool_query_briefs_calls_api(monkeypatch):
    """execute_tool calls the briefs API endpoint."""
    settings = Settings()
    
    # Mock httpx to intercept API calls
    mock_response = MagicMock()
    mock_response.json.return_value = [
        {"id": "1", "company": "Seek", "title": "SWE Grad", "role_type": "grad"}
    ]
    
    with patch("jobbird.chat.httpx.get") as mock_get:
        mock_get.return_value = mock_response
        
        result = execute_tool(
            "query_briefs",
            {"role_type": "grad", "limit": 10},
            settings
        )
        
        assert isinstance(result, list)
        assert len(result) > 0

def test_execute_tool_query_tracker_calls_api(monkeypatch):
    """execute_tool calls the tracker API endpoint."""
    settings = Settings()
    
    mock_response = MagicMock()
    mock_response.json.return_value = [
        {"id": "abc123", "company": "Google", "status": "applied"}
    ]
    
    with patch("jobbird.chat.httpx.get") as mock_get:
        mock_get.return_value = mock_response
        
        result = execute_tool(
            "query_tracker",
            {"status": "applied"},
            settings
        )
        
        assert isinstance(result, list)

def test_execute_tool_invalid_tool_raises_error():
    """execute_tool raises ValueError for unknown tool."""
    settings = Settings()
    
    with pytest.raises(ValueError, match="Unknown tool"):
        execute_tool("unknown_tool", {}, settings)
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
pytest tests/test_chat.py::test_execute_tool_query_briefs_calls_api -v
```

Expected output: FAILED — `NameError: name 'execute_tool' is not defined`

- [ ] **Step 3: Implement execute_tool function**

Add to `jobbird/chat.py`:

```python
import httpx
from jobbird.config import Settings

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
                f"http://localhost:8001/api/briefs",
                params=params
            )
            response.raise_for_status()
            return response.json()
    
    elif tool_name == "query_tracker":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"http://localhost:8001/api/tracker",
                params=params
            )
            response.raise_for_status()
            return response.json()
    
    elif tool_name == "get_brief_summary":
        date = args.get("date", "")
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"http://localhost:8001/api/briefs/summary",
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
                f"http://localhost:8001/api/config"
            )
            response.raise_for_status()
            return response.json()
    
    elif tool_name == "get_pipeline_stats":
        params = {k: v for k, v in args.items() if v is not None}
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"http://localhost:8001/api/tracker/stats",
                params=params
            )
            response.raise_for_status()
            return response.json()
    
    else:
        raise ValueError(f"Unknown tool: {tool_name}")
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
pytest tests/test_chat.py::test_execute_tool_invalid_tool_raises_error -v
```

Expected output: 1 PASSED

- [ ] **Step 5: Commit**

```bash
git add jobbird/chat.py tests/test_chat.py
git commit -m "feat: implement execute_tool for API calls"
```

---

### Task 4: Implement call_claude Function (Tool Calling Loop)

**Files:**
- Modify: `jobbird/chat.py`
- Modify: `tests/test_chat.py`

- [ ] **Step 1: Write failing test for call_claude**

Add to `tests/test_chat.py`:

```python
from jobbird.chat import call_claude
import os

def test_call_claude_with_no_tools(monkeypatch):
    """call_claude returns response when Claude makes no tool calls."""
    # Skip if ANTHROPIC_API_KEY not set
    if not os.getenv("ANTHROPIC_API_KEY"):
        pytest.skip("ANTHROPIC_API_KEY not set")
    
    settings = Settings()
    session = ChatSession("test-123")
    registry = ToolRegistry()
    
    # This will make a real API call to Claude
    response = call_claude(
        session=session,
        user_message="Say hello",
        registry=registry,
        settings=settings
    )
    
    assert isinstance(response, str)
    assert len(response) > 0
    assert "hello" in response.lower()

def test_call_claude_adds_messages_to_session(monkeypatch):
    """call_claude adds user and assistant messages to session."""
    if not os.getenv("ANTHROPIC_API_KEY"):
        pytest.skip("ANTHROPIC_API_KEY not set")
    
    settings = Settings()
    session = ChatSession("test-123")
    registry = ToolRegistry()
    
    initial_count = len(session.messages)
    
    call_claude(
        session=session,
        user_message="hello",
        registry=registry,
        settings=settings
    )
    
    # Should have added user message + assistant response
    assert len(session.messages) > initial_count
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
pytest tests/test_chat.py::test_call_claude_with_no_tools -v
```

Expected output: FAILED — `NameError: name 'call_claude' is not defined`

- [ ] **Step 3: Implement call_claude function**

Add to `jobbird/chat.py`:

```python
from anthropic import Anthropic
from jobbird.config import Settings
import json

async def call_claude(
    session: ChatSession,
    user_message: str,
    registry: ToolRegistry,
    settings: Settings
) -> str:
    """
    Send a user message to Claude, handle tool calling loop, return response.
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
        model="claude-opus-4-7",
        max_tokens=2048,
        tools=tools,
        messages=messages,
    )
    
    # Handle tool calling loop
    while response.stop_reason == "tool_use":
        # Extract tool use blocks
        tool_use_blocks = [block for block in response.content if block.type == "tool_use"]
        
        # Add assistant response to session
        assistant_content = response.content
        session.add_message("assistant", json.dumps([{
            "type": block.type,
            "id": getattr(block, "id", None),
            "name": getattr(block, "name", None),
            "input": getattr(block, "input", None),
        } if block.type == "tool_use" else {"type": "text", "text": block.text}
        for block in assistant_content], default=str))
        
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
        
        # Add tool results to messages
        session.add_message("user", json.dumps(tool_results))
        
        # Call Claude again with tool results
        response = client.messages.create(
            model="claude-opus-4-7",
            max_tokens=2048,
            tools=tools,
            messages=session.get_messages_for_claude(),
        )
    
    # Extract final text response
    final_text = ""
    for block in response.content:
        if hasattr(block, "text"):
            final_text += block.text
    
    # Add assistant final response to session
    session.add_message("assistant", final_text)
    
    return final_text
```

- [ ] **Step 4: Run tests (will skip if API key not set)**

```bash
pytest tests/test_chat.py::test_call_claude_adds_messages_to_session -v
```

Expected output: PASSED or SKIPPED (depending on ANTHROPIC_API_KEY)

- [ ] **Step 5: Commit**

```bash
git add jobbird/chat.py tests/test_chat.py
git commit -m "feat: implement call_claude with tool calling loop"
```

---

### Task 5: Add /api/chat Endpoint to Server

**Files:**
- Modify: `jobbird/server.py`

- [ ] **Step 1: Read existing server.py to understand pattern**

```bash
head -100 /Users/clupa/Documents/projects/automations/job-brief/jobbird/server.py
```

- [ ] **Step 2: Add POST /api/chat endpoint**

Add to `jobbird/server.py` after existing endpoints:

```python
from jobbird.chat import ChatSession, ToolRegistry, call_claude
import asyncio
import uuid

# In-memory session store (cleared when server restarts)
chat_sessions: dict[str, ChatSession] = {}

@app.post("/api/chat")
async def chat_endpoint(request: dict):
    """
    Handle chat requests from frontend.
    
    Request body:
    {
        "message": "user question",
        "session_id": "optional-session-id"
    }
    
    Response:
    {
        "response": "Claude's answer",
        "session_id": "session-id",
        "tool_calls_used": 2,
        "tool_calls_remaining": 28
    }
    """
    message = request.get("message")
    session_id = request.get("session_id")
    
    if not message:
        return {"error": "message is required"}, 400
    
    # Get or create session
    if not session_id:
        session_id = str(uuid.uuid4())
    
    if session_id not in chat_sessions:
        chat_sessions[session_id] = ChatSession(session_id=session_id)
    
    session = chat_sessions[session_id]
    
    # Create tool registry and call Claude
    registry = ToolRegistry()
    
    try:
        response_text = await call_claude(
            session=session,
            user_message=message,
            registry=registry,
            settings=config,
        )
        
        return {
            "response": response_text,
            "session_id": session_id,
            "tool_calls_used": session.tool_call_count,
            "tool_calls_remaining": 30 - session.tool_call_count,
        }
    
    except ValueError as e:
        if "Rate limit exceeded" in str(e):
            return {"error": "Rate limit exceeded"}, 429
        return {"error": str(e)}, 400
    
    except Exception as e:
        return {"error": f"Internal server error: {str(e)}"}, 500
```

- [ ] **Step 3: Test the endpoint manually**

```bash
curl -X POST http://localhost:8001/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "hello"}'
```

Expected output: JSON response with "response" field

- [ ] **Step 4: Commit**

```bash
git add jobbird/server.py
git commit -m "feat: add POST /api/chat endpoint with session management"
```

---

### Task 6: Create Chat API Client in Frontend

**Files:**
- Modify: `ui/lib/api.ts`

- [ ] **Step 1: Read existing api.ts to understand structure**

```bash
head -50 /Users/clupa/Documents/projects/automations/job-brief/ui/lib/api.ts
```

- [ ] **Step 2: Add chat API client function**

Add to `ui/lib/api.ts`:

```typescript
export interface ChatRequest {
  message: string;
  session_id?: string;
}

export interface ChatResponse {
  response: string;
  session_id: string;
  tool_calls_used: number;
  tool_calls_remaining: number;
}

export async function sendChatMessage(req: ChatRequest): Promise<ChatResponse> {
  const response = await fetch(`${API_BASE}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || `Chat error: ${response.status}`);
  }

  return response.json();
}
```

- [ ] **Step 3: Commit**

```bash
git add ui/lib/api.ts
git commit -m "feat: add chat API client"
```

---

### Task 7: Create Chat Component Structure

**Files:**
- Create: `ui/components/chat/ChatContainer.tsx`
- Create: `ui/components/chat/MessageList.tsx`
- Create: `ui/components/chat/InputBox.tsx`
- Create: `ui/components/chat/ToolCallDisplay.tsx`
- Create: `ui/components/chat/RateLimitIndicator.tsx`

- [ ] **Step 1: Create ChatContainer component**

Create `ui/components/chat/ChatContainer.tsx`:

```typescript
"use client";

import React, { useState, useRef, useEffect } from "react";
import { sendChatMessage, ChatResponse } from "@/lib/api";
import MessageList from "./MessageList";
import InputBox from "./InputBox";
import RateLimitIndicator from "./RateLimitIndicator";

interface Message {
  role: "user" | "assistant";
  content: string;
}

export default function ChatContainer() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toolCallsRemaining, setToolCallsRemaining] = useState(30);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Generate session ID on mount
  useEffect(() => {
    setSessionId(`session-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  }, []);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (userMessage: string) => {
    if (!userMessage.trim() || isLoading) return;

    setError(null);
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setIsLoading(true);

    try {
      const response = await sendChatMessage({
        message: userMessage,
        session_id: sessionId,
      });

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: response.response },
      ]);

      setToolCallsRemaining(response.tool_calls_remaining);
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : "Unknown error occurred";

      if (errorMsg.includes("429")) {
        setError("Rate limit exceeded. Please refresh the page to continue.");
      } else {
        setError(errorMsg);
      }

      // Remove the user message on error
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50">
        {messages.length === 0 && !error && (
          <div className="flex items-center justify-center h-full text-gray-400">
            <p>Start a conversation. Ask about jobs, internships, or your applications.</p>
          </div>
        )}

        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
            {error}
          </div>
        )}

        <MessageList messages={messages} isLoading={isLoading} />
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t bg-white p-4">
        <RateLimitIndicator remaining={toolCallsRemaining} />
        <InputBox onSend={handleSendMessage} disabled={isLoading} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create MessageList component**

Create `ui/components/chat/MessageList.tsx`:

```typescript
import React from "react";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface MessageListProps {
  messages: Message[];
  isLoading: boolean;
}

export default function MessageList({ messages, isLoading }: MessageListProps) {
  return (
    <div className="space-y-4">
      {messages.map((msg, idx) => (
        <div
          key={idx}
          className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
        >
          <div
            className={`max-w-md lg:max-w-2xl px-4 py-2 rounded-lg ${
              msg.role === "user"
                ? "bg-blue-500 text-white"
                : "bg-gray-200 text-gray-800"
            }`}
          >
            <p className="whitespace-pre-wrap">{msg.content}</p>
          </div>
        </div>
      ))}

      {isLoading && (
        <div className="flex justify-start">
          <div className="bg-gray-200 text-gray-800 px-4 py-2 rounded-lg">
            <p className="text-sm text-gray-600">Claude is thinking...</p>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Create InputBox component**

Create `ui/components/chat/InputBox.tsx`:

```typescript
"use client";

import React, { useState, useRef } from "react";

interface InputBoxProps {
  onSend: (message: string) => void;
  disabled: boolean;
}

export default function InputBox({ onSend, disabled }: InputBoxProps) {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim() && !disabled) {
      onSend(input);
      setInput("");
      inputRef.current?.focus();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex gap-2">
      <input
        ref={inputRef}
        type="text"
        placeholder="Ask about jobs, internships, or your applications..."
        value={input}
        onChange={(e) => setInput(e.target.value)}
        disabled={disabled}
        className="flex-1 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
      />
      <button
        type="submit"
        disabled={disabled || !input.trim()}
        className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        Send
      </button>
    </form>
  );
}
```

- [ ] **Step 4: Create RateLimitIndicator component**

Create `ui/components/chat/RateLimitIndicator.tsx`:

```typescript
interface RateLimitIndicatorProps {
  remaining: number;
}

export default function RateLimitIndicator({
  remaining,
}: RateLimitIndicatorProps) {
  return (
    <div className="text-sm text-gray-600 mb-2">
      Tool calls remaining: <span className="font-semibold">{remaining}/30</span>
    </div>
  );
}
```

- [ ] **Step 5: Commit all components**

```bash
git add ui/components/chat/
git commit -m "feat: create chat UI components (ChatContainer, MessageList, InputBox, RateLimitIndicator)"
```

---

### Task 8: Create /chat Page Route

**Files:**
- Create: `ui/app/chat/page.tsx`

- [ ] **Step 1: Create chat page**

Create `ui/app/chat/page.tsx`:

```typescript
import ChatContainer from "@/components/chat/ChatContainer";

export const metadata = {
  title: "Chat | jobbird",
  description: "Ask questions about your jobs and applications",
};

export default function ChatPage() {
  return (
    <div className="h-screen flex flex-col">
      <div className="bg-white border-b p-4">
        <h1 className="text-2xl font-bold">Chat Assistant</h1>
        <p className="text-gray-600 text-sm">
          Ask Claude about your jobs, applications, and pipeline
        </p>
      </div>
      <ChatContainer />
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add ui/app/chat/page.tsx
git commit -m "feat: create /chat page route"
```

---

### Task 9: Add Chat to Sidebar Navigation

**Files:**
- Modify: `ui/app/layout.tsx` or `ui/components/Sidebar.tsx`

- [ ] **Step 1: Find sidebar navigation**

```bash
grep -r "Dashboard\|Jobs\|Tracker" /Users/clupa/Documents/projects/automations/job-brief/ui/components --include="*.tsx" | head -10
```

- [ ] **Step 2: Add Chat nav item**

Find the navigation section (likely in Sidebar or layout) and add:

```typescript
<NavItem href="/chat" icon="💬" label="Chat" />
```

Or if using a different nav pattern, adapt accordingly to match existing style.

- [ ] **Step 3: Commit**

```bash
git add ui/app/layout.tsx  # or relevant nav file
git commit -m "feat: add Chat to sidebar navigation"
```

---

### Task 10: Integration Test & Manual Verification

**Files:**
- Create: `tests/test_chat_integration.py` (optional, for backend verification)

- [ ] **Step 1: Start backend server**

```bash
cd /Users/clupa/Documents/projects/automations/job-brief
python -m jobbird --server
```

This starts the server on port 8001.

- [ ] **Step 2: Start frontend dev server (in another terminal)**

```bash
cd /Users/clupa/Documents/projects/automations/job-brief/ui
npm run dev
```

This starts on port 3000.

- [ ] **Step 3: Open chat page in browser**

Go to `http://localhost:3000/chat`

- [ ] **Step 4: Test basic query**

Send message: "hello"
Expected: Claude responds with a greeting

- [ ] **Step 5: Test data query**

Send message: "any internships?"
Expected: Claude queries briefs and reports results

- [ ] **Step 6: Test tracker query**

Send message: "show me my applied jobs"
Expected: Claude queries tracker and displays applications

- [ ] **Step 7: Test rate limit**

Send 30+ queries rapidly (or manually increment counter)
Expected: After 30 tool calls, get "Rate limit exceeded" error

- [ ] **Step 8: Test refresh clears state**

Send a few messages, then refresh page
Expected: Chat clears, new session starts

- [ ] **Step 9: Run backend tests**

```bash
pytest tests/test_chat.py -v
pytest tests/test_chat_integration.py -v
```

Expected: All tests pass

- [ ] **Step 10: Final commit**

```bash
git add tests/
git commit -m "test: add chat integration tests and manual verification"
```

---

## Summary

This plan implements the chat feature in 10 focused tasks:

1. **ChatSession class** — manage session state and rate limiting
2. **ToolRegistry** — define 8 tools available to Claude
3. **execute_tool** — execute tool calls against API endpoints
4. **call_claude** — orchestrate Claude API calls with tool calling loop
5. **/api/chat endpoint** — backend HTTP handler
6. **Chat API client** — frontend TypeScript client
7. **Chat UI components** — ChatContainer, MessageList, InputBox, RateLimitIndicator
8. **/chat page** — new route in Next.js
9. **Sidebar navigation** — add Chat to nav
10. **Integration testing** — manual verification and automated tests

Each task produces testable, working code. No placeholder steps. All changes are incremental and can be committed independently.
