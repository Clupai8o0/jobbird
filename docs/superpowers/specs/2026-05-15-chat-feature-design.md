# Chat Feature Design

**Date:** 2026-05-15  
**Feature:** Natural language chat interface powered by Claude API  
**Scope:** MVP with full API access, tool calling, rate limiting  

---

## Overview

Add a `/chat` page to the jobbird dashboard where users can ask natural language questions about jobs, applications, and pipeline data. Claude API handles user queries through tool calling—Claude can query briefs, search the tracker, update applications, and analyze pipeline metrics.

**Core principle:** Users ask conversational questions ("any internships?", "mark this as applied", "what's the conversion rate?") and Claude translates them into API calls, synthesizes results, and responds naturally.

---

## Requirements

### Functional

1. **Conversational interface** — text input, message history (within session), Claude responses
2. **Full API access** — Claude can query briefs, tracker, config, and generate insights
3. **Mutations allowed** — Claude can update application statuses, modify notes
4. **Session-scoped state** — conversation history persists during page usage but clears on refresh
5. **Rate limiting** — prevent runaway queries (30 tool calls per session)
6. **Error resilience** — handle API failures gracefully, surface errors to user via Claude

### Non-functional

- Latency: Response time < 10s for typical queries (Claude + backend API calls)
- Error handling: Graceful degradation; always show user-friendly error messages
- No persistent chat history (MVP scope — future enhancement)
- No multi-user session management (single-user app assumption)

---

## Architecture

### Data Flow

```
User Input
    ↓
Frontend: /chat page captures message
    ↓
POST /api/chat with { message, session_id }
    ↓
Backend: jobbird/chat.py
    ├─ Load/create ChatSession
    ├─ Call Claude API with tool definitions
    │   ├─ Claude analyzes message
    │   ├─ Claude generates tool call(s)
    │   ├─ Backend executes tool(s)
    │   ├─ Results sent back to Claude
    │   └─ Claude synthesizes response
    ├─ Increment rate limit counter
    └─ Return response to frontend
    ↓
Frontend: Display Claude's response + tool calls
    ↓
User reads response, asks follow-up
```

### Backend Module Structure

**New file: `jobbird/chat.py`**

```python
class ChatSession:
    """Manages single chat session state."""
    session_id: str
    messages: list[Message]  # (role, content)
    tool_call_count: int
    created_at: datetime
    
    def add_message(role, content) -> None
    def increment_tool_calls(count: int) -> bool  # returns False if rate limit hit
    def reset() -> None

class ToolRegistry:
    """Defines tools Claude can call."""
    # Maps tool name → function signature + description
    tools: dict[str, ToolDefinition]
    
    def get_definitions() -> list[dict]  # for Claude API
    def execute(tool_name: str, args: dict) -> any

def call_claude(session: ChatSession, user_message: str) -> str:
    """
    Send message + tools to Claude, handle tool calling loop.
    Returns final synthesized response.
    """

def execute_tool(tool_name: str, args: dict, config: RuntimeConfig) -> any:
    """Execute a single tool call against the API."""
```

**New endpoint: `POST /api/chat`**

Request:
```json
{
  "message": "any internships?",
  "session_id": "optional-session-id"
}
```

Response:
```json
{
  "response": "I found 3 internships...",
  "session_id": "session-abc123",
  "tool_calls": [
    {
      "tool": "query_briefs",
      "args": {"role_type": "internship"},
      "result": [...]
    }
  ],
  "usage": {
    "input_tokens": 500,
    "output_tokens": 200,
    "tool_calls_used": 2,
    "tool_calls_remaining": 28
  }
}
```

---

## Tool Definitions

Claude has access to these tools (with descriptions/schemas for Claude):

### 1. `query_briefs`
Query job briefs by filters.
- **Args:** `date` (optional), `company`, `title`, `role_type`, `keywords`, `limit` (default 20)
- **Returns:** List of job objects with company, title, source, description, link

### 2. `query_tracker`
Search application tracker.
- **Args:** `status` (saved/applied/interview/offer/rejected/withdrawn), `company`, `date_from`, `date_to`, `limit` (default 20)
- **Returns:** List of applications with id, company, title, status, notes, date

### 3. `get_brief_summary`
Get metadata/stats for today's brief or a specific date.
- **Args:** `date` (optional, defaults to today)
- **Returns:** Summary object with counts by role_type, top companies, total roles

### 4. `get_application_details`
Get full record for a single application.
- **Args:** `application_id` (required)
- **Returns:** Application object with full history, notes, status changes

### 5. `update_application`
Modify application status or notes.
- **Args:** `application_id`, `status` (optional), `notes` (optional)
- **Returns:** Updated application object

### 6. `delete_application`
Remove application from tracker.
- **Args:** `application_id`
- **Returns:** Confirmation message

### 7. `get_config`
Read current runtime configuration.
- **Args:** None
- **Returns:** RuntimeConfig object (role targets, filters, scoring weights)

### 8. `get_pipeline_stats`
Aggregated pipeline metrics.
- **Args:** `start_date` (optional), `end_date` (optional)
- **Returns:** Stats object with pipeline counts, conversion rates, time-to-offer metrics

---

## Frontend Implementation

**New file: `ui/app/chat/page.tsx`**

Components:
- `ChatContainer` — main page wrapper
- `MessageList` — displays conversation (user messages and Claude responses)
- `InputBox` — text input with send button
- `ToolCallDisplay` — optional disclosure showing which tools Claude called (e.g., "Searched 50 briefs")
- `RateLimitIndicator` — shows remaining tool calls (e.g., "28 calls remaining")
- `ErrorMessage` — displays errors (rate limit, API failures)

State management:
- `messages: Message[]` — conversation history
- `sessionId: string` — generated on mount
- `isLoading: boolean` — show spinner during API call
- `error: string | null` — current error state
- `toolCallsRemaining: number` — track rate limit

Behavior:
- On mount: Generate session ID, clear any previous messages (refresh clears state)
- On send: POST to `/api/chat`, stream response, append to messages
- On error: Show friendly error message, allow user to retry
- On rate limit: Show "session quota exceeded, refresh to continue"

---

## Rate Limiting

**Strategy:** Per-session, in-memory counter

- **Limit:** 30 tool calls per session
- **Scope:** Resets on page refresh (stateless, no persistence)
- **Enforcement:** Backend tracks `ChatSession.tool_call_count`, increments on each tool execution, returns 429 if exceeded
- **Frontend feedback:** Display remaining calls in UI, show "rate limit exceeded" on 429

**Rationale:** 30 calls is generous for a multi-turn conversation (typical query = 1-3 calls) while preventing accidental query loops.

---

## Error Handling

| Error | Handling |
|-------|----------|
| **API endpoint 400/500** | Claude sees error, can rephrase or ask clarification; user sees Claude's response |
| **Tool execution fails** | Claude retries with different args or informs user of the limitation |
| **Claude API timeout/error** | Frontend shows "service unavailable, please try again" |
| **Rate limit hit (429)** | Frontend shows "tool quota exceeded this session (30 calls), refresh the page to continue" |
| **Large result sets** | Tools paginate/truncate (e.g., first 50 results) to avoid token explosion |
| **Invalid tool call** | Claude auto-retries if it calls a tool incorrectly (invalid args) |

---

## Integration Points

### With Existing Codebase

- **API endpoints:** `/api/chat` is new; tool implementations call existing `/api/briefs`, `/api/tracker`, `/api/config` endpoints
- **Models:** Use existing `Brief`, `Application`, `RuntimeConfig` Pydantic models
- **Server:** Add chat endpoint to `jobbird/server.py`, reuse request/response patterns
- **UI:** New route in Next.js app, use existing Tailwind/component library

### Dependencies

- **Anthropic SDK** — for Claude API calls (already in `pyproject.toml` if `ANTHROPIC_API_KEY` is set)
- **No new external deps** — use existing httpx, pydantic, etc.

---

## Future Enhancements (Out of Scope)

- Persistent chat history (save to database)
- Chat search / retrieval of past conversations
- System prompts / persona tuning
- Multi-user sessions with separate rate limits
- Streaming responses (return partial responses as Claude generates)
- Advanced analytics (track which questions are asked, which tools are used most)

---

## Testing Strategy

**Unit tests:**
- `test_chat_session` — session state management, rate limiting logic
- `test_tool_registry` — tool definitions, execution
- `test_call_claude` — mocked Claude API calls, tool calling loop

**Integration tests:**
- `test_api_chat_endpoint` — full request/response cycle with mocked Claude
- `test_tool_execution` — each tool's integration with actual API endpoints

**Manual testing:**
- Ask simple queries ("any internships?")
- Test tool calling loop (Claude calls multiple tools)
- Test rate limiting (verify 30-call limit and 429 response)
- Test error handling (break an API endpoint, verify graceful error)
- Test mutations (update application status via chat)

---

## Migration / Rollout

No breaking changes. This is a new feature:
1. Implement `jobbird/chat.py` module
2. Add `/api/chat` endpoint to server
3. Add `/chat` page to UI
4. Test end-to-end
5. Merge and deploy

Existing features (scraper, tracker, dashboard) unaffected.
