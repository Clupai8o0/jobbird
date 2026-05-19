# jobbird MCP guide

A how-to for exposing jobbird's HTTP API as an MCP server so Claude Code can drive the application tracker, edit runtime parameters, and manage secrets without you leaving the editor.

The MCP server is a thin FastMCP layer over the existing FastAPI server (`jobbird/server.py`). Auth is a single shared secret (`JOBBIRD_API_KEY`) kept in `.env`.

---

## 1. Components

| Piece | Where | Status |
|---|---|---|
| FastAPI server | `jobbird/server.py` (`run_server`, port 8001) | Exists |
| Runtime config | `jobbird/runtime_config.py` (`RuntimeConfig`) | Exists |
| Tracker | `jobbird/tracker.py` (`data/tracker.json`) | Exists |
| `.env` writer | `_write_env_file` in `server.py` (whitelisted keys) | Exists |
| **Auth middleware** | `jobbird/auth.py` | **Add** |
| **MCP server** | `jobbird/mcp_server.py` | **Add** |
| **Key-gen CLI** | `jobbird/__main__.py` subcommand | **Add** |

---

## 2. Auth model

One symmetric secret, `JOBBIRD_API_KEY`, lives in `.env`. The FastAPI server requires it on every `/api/*` call except `/api/health`. The MCP server reads it from the same `.env` and sends it on every upstream request.

This matches how `ANTHROPIC_API_KEY` is already handled by `jobbird/config.py` — no new secret store, no per-user accounts. Localhost only; do **not** expose port 8001 publicly with this scheme.

### Header

```
X-Jobbird-Key: <key>
```

### Key format

32 random URL-safe bytes:

```python
import secrets
secrets.token_urlsafe(32)
```

---

## 3. Setup

### 3.1 Add the auth middleware

Create `jobbird/auth.py`:

```python
from fastapi import HTTPException, Request
from jobbird.config import get_settings

_PUBLIC_PATHS = {"/api/health", "/docs", "/openapi.json", "/redoc"}

async def require_api_key(request: Request, call_next):
    if request.url.path in _PUBLIC_PATHS:
        return await call_next(request)
    expected = getattr(get_settings(), "jobbird_api_key", None)
    if not expected:
        # Unset key = auth disabled (dev mode). Log once at startup instead
        # of blocking every request when running without auth.
        return await call_next(request)
    if request.headers.get("X-Jobbird-Key") != expected:
        raise HTTPException(status_code=401, detail="Invalid or missing X-Jobbird-Key")
    return await call_next(request)
```

Register it in `server.py` (right after `CORSMiddleware`):

```python
from jobbird.auth import require_api_key
app.middleware("http")(require_api_key)
```

Add `jobbird_api_key: str | None = None` to `Settings` in `jobbird/config.py`.

### 3.2 Key generation CLI

Add a `keygen` subcommand to `jobbird/__main__.py`:

```python
# Inside the existing argparse setup
sub.add_parser("keygen", help="Generate JOBBIRD_API_KEY and write to .env")
```

Handler:

```python
def cmd_keygen() -> None:
    import secrets
    from jobbird.server import _read_env_file, _write_env_file
    if _read_env_file().get("JOBBIRD_API_KEY"):
        print("JOBBIRD_API_KEY already set in .env — refusing to overwrite")
        raise SystemExit(1)
    key = secrets.token_urlsafe(32)
    _write_env_file({"JOBBIRD_API_KEY": key})
    print(f"Wrote JOBBIRD_API_KEY to .env\n{key}")
```

Also extend `_EDITABLE_ENV_KEYS` in `server.py` to include `JOBBIRD_API_KEY` so the existing `PATCH /api/config` endpoint can rotate it.

Usage:

```bash
uv run python -m jobbird keygen
```

### 3.3 MCP server

Install the SDK (add to `pyproject.toml`):

```
mcp>=1.0
```

Create `jobbird/mcp_server.py`:

```python
"""FastMCP server exposing jobbird's HTTP API as MCP tools."""
from __future__ import annotations

import os
from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP

BASE_URL = os.environ.get("JOBBIRD_BASE_URL", "http://127.0.0.1:8001")
API_KEY = os.environ.get("JOBBIRD_API_KEY", "")

mcp = FastMCP("jobbird")


def _client() -> httpx.Client:
    headers = {"X-Jobbird-Key": API_KEY} if API_KEY else {}
    return httpx.Client(base_url=BASE_URL, headers=headers, timeout=30.0)


# ---- Tracker ----

@mcp.tool()
def tracker_list() -> dict[str, Any]:
    """List all tracked applications and pipeline counts."""
    with _client() as c:
        return c.get("/api/tracker").raise_for_status().json()

@mcp.tool()
def tracker_add(
    company: str, title: str, url: str,
    status: str = "saved", location: str = "", source: str = "indeed",
) -> dict[str, Any]:
    """Add a job to the tracker. status ∈ saved|applied|interview|offer|rejected|withdrawn."""
    body = {"company": company, "title": title, "url": url,
            "status": status, "location": location, "source": source}
    with _client() as c:
        return c.post("/api/tracker", json=body).raise_for_status().json()

@mcp.tool()
def tracker_update(
    app_id: str, status: str | None = None,
    notes: str | None = None, note: str = "",
) -> dict[str, Any]:
    """Update a tracked application's status/notes. note is appended to history."""
    body = {"status": status, "notes": notes, "note": note}
    with _client() as c:
        return c.patch(f"/api/tracker/{app_id}", json=body).raise_for_status().json()

@mcp.tool()
def tracker_delete(app_id: str) -> dict[str, Any]:
    with _client() as c:
        return c.delete(f"/api/tracker/{app_id}").raise_for_status().json()

@mcp.tool()
def tracker_integrity() -> dict[str, int]:
    """Dedupe + normalize statuses + drop unrepairable records."""
    with _client() as c:
        return c.post("/api/tracker/integrity").raise_for_status().json()


# ---- Parameters ----

@mcp.tool()
def config_get() -> dict[str, Any]:
    """Full runtime config snapshot (env, sources, scoring, filters, role targets)."""
    with _client() as c:
        return c.get("/api/config").raise_for_status().json()

@mcp.tool()
def config_patch(updates: dict[str, Any]) -> dict[str, Any]:
    """Patch any subset of: sources_enabled, source_options, scoring_weights,
    filter_rules, role_targets, student_availability, or whitelisted env keys
    (VAULT_PATH, ANTHROPIC_API_KEY, CLAUDE_MODEL, LOG_LEVEL, JOBBIRD_API_KEY)."""
    with _client() as c:
        return c.patch("/api/config", json=updates).raise_for_status().json()


# ---- Secrets ----

@mcp.tool()
def set_anthropic_key(key: str) -> dict[str, Any]:
    """Write ANTHROPIC_API_KEY to .env (enables Claude one-liners in briefs)."""
    with _client() as c:
        return c.patch("/api/config", json={"ANTHROPIC_API_KEY": key}).raise_for_status().json()

@mcp.tool()
def rotate_jobbird_key(new_key: str) -> dict[str, Any]:
    """Rotate the MCP/API auth key. Caller must update its own env afterwards."""
    with _client() as c:
        return c.patch("/api/config", json={"JOBBIRD_API_KEY": new_key}).raise_for_status().json()


# ---- Runs ----

@mcp.tool()
def run_pipeline(dry_run: bool = False, sources: str | None = None,
                 date: str | None = None) -> dict[str, Any]:
    """Kick off a pipeline run in the background."""
    body = {"dry_run": dry_run, "sources": sources, "date": date}
    with _client() as c:
        return c.post("/api/run", json={k: v for k, v in body.items() if v is not None}).raise_for_status().json()

@mcp.tool()
def run_status() -> dict[str, Any]:
    with _client() as c:
        return c.get("/api/run/status").raise_for_status().json()


if __name__ == "__main__":
    mcp.run()
```

### 3.4 Register with Claude Code

Add a `.mcp.json` at the repo root (or merge into an existing one):

```json
{
  "mcpServers": {
    "jobbird": {
      "command": "uv",
      "args": ["run", "python", "-m", "jobbird.mcp_server"],
      "env": {
        "JOBBIRD_API_KEY": "${JOBBIRD_API_KEY}",
        "JOBBIRD_BASE_URL": "http://127.0.0.1:8001"
      }
    }
  }
}
```

Claude Code substitutes `${JOBBIRD_API_KEY}` from your shell. Source `.env` before launching Claude Code, or invoke via `uv run` which loads `.env` automatically.

---

## 4. End-to-end bootstrap

```bash
# 1. Generate the key
uv run python -m jobbird keygen
# → writes JOBBIRD_API_KEY=... to .env

# 2. Start the API
uv run jobbird-server  # port 8001

# 3. Add the Anthropic key (either via Claude Code's MCP tool, or directly):
curl -X PATCH http://127.0.0.1:8001/api/config \
  -H "X-Jobbird-Key: $JOBBIRD_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"ANTHROPIC_API_KEY": "sk-ant-..."}'

# 4. Restart Claude Code so it picks up .mcp.json
```

From Claude Code, the tools above appear under the `jobbird` server. Sample prompts that should "just work":

- *"Move the Atlassian application to interview status and add a note about the recruiter call on Friday."* → `tracker_list` then `tracker_update`.
- *"Bump my visa-sponsor scoring weight to 30 and turn LinkedIn back on."* → `config_patch({"scoring_weights": {...}, "sources_enabled": {"linkedin": true}})`.
- *"Add my new Anthropic key sk-ant-xxxx."* → `set_anthropic_key`.
- *"Run the pipeline as a dry run for today."* → `run_pipeline(dry_run=True)`.

---

## 5. Tool surface (cheat sheet)

| Tool | Maps to | Use for |
|---|---|---|
| `tracker_list` | `GET /api/tracker` | Inspect pipeline + counts |
| `tracker_add` | `POST /api/tracker` | Save a new application |
| `tracker_update` | `PATCH /api/tracker/{id}` | Change status / notes |
| `tracker_delete` | `DELETE /api/tracker/{id}` | Remove a record |
| `tracker_integrity` | `POST /api/tracker/integrity` | Dedupe + normalize |
| `config_get` | `GET /api/config` | Read full config |
| `config_patch` | `PATCH /api/config` | Tune sources / scoring / filters / role targets / env keys |
| `set_anthropic_key` | `PATCH /api/config` | Convenience: only writes `ANTHROPIC_API_KEY` |
| `rotate_jobbird_key` | `PATCH /api/config` | Rotate the MCP auth key |
| `run_pipeline` | `POST /api/run` | Start a run |
| `run_status` | `GET /api/run/status` | Tail logs / check exit code |

Patchable fields on `config_patch`:

- `sources_enabled` — `{seek, greenhouse, deakin_talent, gradconnection, indeed, eventbrite, meetup, luma, devpost, linkedin}`
- `source_options.deakin_talent` — `{scrape_jobs, scrape_internships, scrape_student_jobs, *_query}`
- `scoring_weights` — see `RuntimeConfig.scoring_weights`
- `filter_rules` — see `RuntimeConfig.filter_rules`
- `role_targets` — `{job_titles, internship_titles, event_keywords, hackathon_keywords, include_remote_hackathons, allow_unpaid_internships}`
- `student_availability` — `in_study | on_break | graduated`
- env keys — `VAULT_PATH, ANTHROPIC_API_KEY, CLAUDE_MODEL, LOG_LEVEL, JOBBIRD_API_KEY`

---

## 6. Verifying auth

```bash
# Without the header → 401
curl -i http://127.0.0.1:8001/api/tracker

# With the header → 200
curl -H "X-Jobbird-Key: $JOBBIRD_API_KEY" http://127.0.0.1:8001/api/tracker
```

The UI at `localhost:3000` will also need to send the header — update `ui/lib/api.ts` to attach `X-Jobbird-Key` from a Next.js env var (`NEXT_PUBLIC_JOBBIRD_API_KEY` is fine for a localhost-only setup) once auth is on.

---

## 7. Security notes

- Bind the FastAPI server to `127.0.0.1` only — don't expose port 8001 externally. The single-key model has no rotation guarantees, no per-tool scoping, no rate limiting.
- `.env` stays gitignored. Don't paste `JOBBIRD_API_KEY` into commits, PR descriptions, or shared logs.
- The `ANTHROPIC_API_KEY` write path passes through the auth middleware, so an attacker who can hit `/api/config` can exfiltrate it via `GET /api/config` only if you change `get_config` to return the raw value — currently it only reports `anthropic_api_key_set: bool`. Keep it that way.
- Rotation: `rotate_jobbird_key` writes the new key to `.env` but the running Claude Code process still has the old key in memory. Restart it after rotation.

---

## 8. Open extensions

- Per-tool scopes (read-only vs write) by issuing two keys.
- Add `target_employers` tools (the `/api/target-employers` endpoints already exist).
- Streamed `run_status` over MCP resources instead of polling.
