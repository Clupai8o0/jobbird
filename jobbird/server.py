"""FastAPI server backing the dashboard UI.

The pipeline persists each run as a structured JSON sidecar (see
:mod:`jobbird.store`), so the brief endpoints just deserialize that — no
Markdown round-tripping. Runtime knobs (sources, scoring, filters) are read
from and written to :class:`jobbird.runtime_config.RuntimeConfig`, which the
pipeline actually consumes, so dashboard edits change real runs.
"""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
import sys
import uuid
from datetime import date, datetime, timezone
from typing import Any

import uvicorn
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from jobbird import cookie_store, market_insight, store, tracker
from jobbird.chat import ChatSession, ToolRegistry, call_claude
from jobbird.config import get_settings
from jobbird.market_insight import MarketInsight
from jobbird.models import (
    Application,
    ApplicationStatus,
    Brief,
    Event,
    Hackathon,
    JobPosting,
    SourceName,
    StudentAvailability,
    VisaStatus,
)
from jobbird.runtime_config import (
    DEFAULT_MODELS,
    FeatureLLMOverride,
    LLMConfig,
    RuntimeConfig,
    SourceOptions,
)

app = FastAPI(title="jobbird-server", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001"],
    allow_origin_regex=r"chrome-extension://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# In-memory session store for chat (cleared when server restarts)
chat_sessions: dict[str, ChatSession] = {}

# Single-flight lock for market-insight refresh — the call can take 30s+ and
# each one burns API credits, so we serialize and let later callers wait.
_insight_refresh_lock = asyncio.Lock()


# ---------------------------------------------------------------------------
# Brief → UI payload serialization
# ---------------------------------------------------------------------------

def _job_payload(job: JobPosting, rank: int) -> dict[str, Any]:
    return {
        "rank": rank,
        "company": job.company,
        "title": job.title,
        "score": job.score,
        "url": str(job.url),
        "source": job.source.value,
        "location": job.location,
        "posted_date": job.posted_date.isoformat() if job.posted_date else None,
        "salary": job.salary_label or None,
        "remote_friendly": job.remote_friendly,
        "visa_status": job.visa.value,
        "why": job.why_this_one or None,
    }


def _event_payload(ev: Event) -> dict[str, Any]:
    return {
        "title": ev.title,
        "organizer": ev.organizer,
        "date": ev.start.date().isoformat(),
        "time": ev.start.strftime("%H:%M"),
        "location": ev.location or None,
        "url": str(ev.url),
    }


def _hackathon_payload(h: Hackathon) -> dict[str, Any]:
    return {
        "title": h.title,
        "organizer": h.organizer,
        "start_date": h.start.isoformat(),
        "end_date": h.end.isoformat() if h.end else None,
        "location": h.location or None,
        "url": str(h.url),
    }


def _brief_payload(brief: Brief) -> dict[str, Any]:
    return {
        "date": brief.target_date.isoformat(),
        "generated_at": brief.generated_at.isoformat(),
        "sources_run": [s.value for s in brief.sources_run],
        "sources_failed": [s.value for s in brief.sources_failed],
        "roles_found": brief.roles_before_filter,
        "roles_after_filter": brief.roles_after_filter,
        "runtime_seconds": round(brief.runtime_seconds, 2),
        "today_action": brief.today_action,
        "linkedin_search": brief.linkedin_search,
        "top_roles": [_job_payload(j, i + 1) for i, j in enumerate(brief.top_roles)],
        "all_roles": [_job_payload(j, i + 1) for i, j in enumerate(brief.all_roles)],
        "events": [_event_payload(e) for e in brief.events],
        "hackathons": [_hackathon_payload(h) for h in brief.hackathons],
    }


# ---------------------------------------------------------------------------
# .env helpers (env/secrets live in .env, not runtime_config.json)
# ---------------------------------------------------------------------------

_ENV_FILE = get_settings().project_root / ".env"
_EDITABLE_ENV_KEYS = {"VAULT_PATH", "PROFILE_PATH", "ANTHROPIC_API_KEY", "CLAUDE_MODEL", "LOG_LEVEL"}


def _read_env_file() -> dict[str, str]:
    result: dict[str, str] = {}
    if not _ENV_FILE.exists():
        return result
    for line in _ENV_FILE.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        result[k.strip()] = v.strip()
    return result


def _write_env_file(updates: dict[str, str]) -> None:
    existing = _ENV_FILE.read_text().splitlines() if _ENV_FILE.exists() else []
    updated_keys: set[str] = set()
    new_lines: list[str] = []
    for line in existing:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in updates:
                new_lines.append(f"{key}={updates[key]}")
                updated_keys.add(key)
                continue
        new_lines.append(line)
    for key, value in updates.items():
        if key not in updated_keys:
            new_lines.append(f"{key}={value}")
    _ENV_FILE.write_text("\n".join(new_lines) + "\n")


# ---------------------------------------------------------------------------
# Background run task
# ---------------------------------------------------------------------------

_current_run: dict[str, Any] = {
    "running": False,
    "started_at": None,
    "exit_code": None,
    "log_lines": [],
    "error": None,
    "proc": None,
}


def _jobbird_command(dry_run: bool, sources: str | None, date_str: str | None) -> list[str]:
    """Build the CLI invocation, preferring `uv run` when available."""
    args = ["-m", "jobbird"]
    if dry_run:
        args.append("--dry-run")
    if sources:
        args += ["--sources", sources]
    if date_str:
        args += ["--date", date_str]
    try:
        subprocess.run(["uv", "--version"], capture_output=True, check=True)
        return ["uv", "run", "python", *args]
    except (FileNotFoundError, subprocess.CalledProcessError):
        return [sys.executable, *args]


async def _do_run(dry_run: bool, sources: str | None, date_str: str | None) -> None:
    _current_run.update(
        running=True,
        started_at=datetime.now(timezone.utc).isoformat(),
        exit_code=None,
        log_lines=[],
        error=None,
    )
    cmd = _jobbird_command(dry_run, sources, date_str)
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            cwd=str(get_settings().project_root),
        )
        _current_run["proc"] = proc
        assert proc.stdout is not None
        async for raw_line in proc.stdout:
            _current_run["log_lines"].append(raw_line.decode(errors="replace").rstrip())
        await proc.wait()
        _current_run["exit_code"] = proc.returncode
    except Exception as exc:  # noqa: BLE001 — surface failure to the UI, don't crash the server
        _current_run["error"] = str(exc)
        _current_run["exit_code"] = -1
    finally:
        _current_run["running"] = False
        _current_run["proc"] = None


# ---------------------------------------------------------------------------
# Health & briefs
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health() -> dict[str, Any]:
    settings = get_settings()
    return {"status": "ok", "version": app.version, "vault_path": str(settings.vault_path)}


@app.get("/api/brief/list")
def brief_list() -> list[dict[str, str]]:
    return [
        {"date": d.isoformat(), "filename": f"{d.isoformat()}-job-brief.md"}
        for d in store.list_brief_dates()
    ]


@app.get("/api/brief/latest")
def brief_latest() -> dict[str, Any]:
    brief = store.latest_brief()
    if brief is None:
        raise HTTPException(status_code=404, detail="No briefs found — run the pipeline first")
    return _brief_payload(brief)


@app.get("/api/brief/{date_str}")
def brief_by_date(date_str: str) -> dict[str, Any]:
    if not _DATE_RE.match(date_str):
        raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD")
    brief = store.load_brief(date.fromisoformat(date_str))
    if brief is None:
        raise HTTPException(status_code=404, detail=f"Brief not found for {date_str}")
    return _brief_payload(brief)


@app.get("/api/history")
def run_history() -> list[dict[str, Any]]:
    return store.read_run_log()


# ---------------------------------------------------------------------------
# Runtime config — sources, scoring, filters
# ---------------------------------------------------------------------------

def _llm_payload(llm: LLMConfig, env_anthropic_key: str | None) -> dict[str, Any]:
    """Serialize LLMConfig for the UI without leaking the raw API keys.

    Each provider gets a ``_configured`` flag the UI shows as a status pill;
    the persisted key value is only sent back as a length so the UI can render
    a placeholder like ``•••• (40 chars)`` without holding the secret in
    React state.
    """
    fallback_anthropic = bool(env_anthropic_key) and not llm.anthropic_api_key
    return {
        "default_provider": llm.default_provider,
        "default_model": llm.default_model,
        "default_models": DEFAULT_MODELS,
        "ollama_host": llm.ollama_host,
        "credentials": {
            "anthropic": {
                "configured": bool(llm.anthropic_api_key) or bool(env_anthropic_key),
                "length": len(llm.anthropic_api_key),
                "source": "env" if fallback_anthropic else ("runtime_config" if llm.anthropic_api_key else "none"),
            },
            "openai": {
                "configured": bool(llm.openai_api_key) or bool(os.environ.get("OPENAI_API_KEY")),
                "length": len(llm.openai_api_key),
                "source": "runtime_config" if llm.openai_api_key else ("env" if os.environ.get("OPENAI_API_KEY") else "none"),
            },
            "gemini": {
                "configured": bool(llm.gemini_api_key) or bool(os.environ.get("GEMINI_API_KEY")),
                "length": len(llm.gemini_api_key),
                "source": "runtime_config" if llm.gemini_api_key else ("env" if os.environ.get("GEMINI_API_KEY") else "none"),
            },
            "ollama": {"configured": True, "length": 0, "source": "runtime_config"},
        },
        "feature_overrides": {
            k: v.model_dump(exclude_none=True) for k, v in llm.feature_overrides.items()
        },
    }


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    settings = get_settings()
    config = RuntimeConfig.load()
    env_vals = _read_env_file()
    return {
        "env": {
            "vault_path": str(settings.vault_path),
            "profile_path": str(settings.profile_path) if settings.profile_path else None,
            "claude_model": settings.claude_model,  # legacy; UI now reads llm.default_model
            "log_level": settings.log_level,
            "anthropic_api_key_set": bool(settings.anthropic_api_key) or bool(config.llm.anthropic_api_key),
        },
        "raw_env": {k: v for k, v in env_vals.items() if k != "ANTHROPIC_API_KEY"},
        "llm": _llm_payload(config.llm, settings.anthropic_api_key),
        "sources_enabled": config.sources_enabled,
        "source_options": config.source_options.model_dump(),
        "scoring_weights": config.scoring_weights.model_dump(),
        "filter_rules": config.filter_rules.model_dump(),
        "role_targets": config.role_targets.model_dump(),
        "student_availability": config.student_availability.value,
    }


@app.patch("/api/config")
def patch_config(body: dict[str, Any]) -> dict[str, Any]:
    env_updates = {k: str(body[k]) for k in _EDITABLE_ENV_KEYS if k in body}
    if env_updates:
        _write_env_file(env_updates)

    config = RuntimeConfig.load()
    if "sources_enabled" in body:
        config.sources_enabled.update(body["sources_enabled"])
    if "source_options" in body:
        config.source_options = _merge_source_options(config, body["source_options"])
    if "scoring_weights" in body:
        config.scoring_weights = config.scoring_weights.model_copy(
            update=body["scoring_weights"]
        )
    if "filter_rules" in body:
        config.filter_rules = config.filter_rules.model_copy(update=body["filter_rules"])
    if "role_targets" in body:
        config.role_targets = config.role_targets.model_copy(update=body["role_targets"])
    if "student_availability" in body:
        try:
            config.student_availability = StudentAvailability(body["student_availability"])
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown availability '{body['student_availability']}'",
            )
    if "llm" in body:
        config.llm = _merge_llm_config(config.llm, body["llm"])
    RuntimeConfig.model_validate(config.model_dump()).save()
    return {"ok": True}


def _merge_llm_config(existing: LLMConfig, patch: dict[str, Any]) -> LLMConfig:
    """Apply a partial LLM patch from the UI.

    API keys are only overwritten when the patch supplies a non-empty string —
    sending an empty string is the explicit "clear this key" signal so the UI
    can render placeholders without accidentally wiping credentials on save.
    """
    if not isinstance(patch, dict):
        raise HTTPException(status_code=400, detail="llm must be an object")
    data = existing.model_dump()
    for key in ("default_provider", "default_model", "ollama_host"):
        if key in patch and patch[key] is not None:
            data[key] = patch[key]
    # Credentials: distinguish "not in patch" from "explicitly cleared".
    for key in ("anthropic_api_key", "openai_api_key", "gemini_api_key"):
        if key in patch:
            value = patch[key]
            # ``None`` means "leave alone" (form didn't touch it). Empty string
            # means "clear". Any other string overwrites.
            if value is None:
                continue
            data[key] = str(value)
    if "feature_overrides" in patch:
        overrides_raw = patch["feature_overrides"] or {}
        if not isinstance(overrides_raw, dict):
            raise HTTPException(status_code=400, detail="feature_overrides must be an object")
        overrides: dict[str, dict[str, Any]] = {}
        for feature_key, val in overrides_raw.items():
            if not isinstance(val, dict):
                continue
            # Drop empty / null fields so the override stays as "inherit".
            cleaned = {k: v for k, v in val.items() if v}
            if cleaned:
                overrides[feature_key] = cleaned
        data["feature_overrides"] = overrides
    return LLMConfig.model_validate(data)


@app.get("/api/sources")
def get_sources() -> dict[str, bool]:
    return RuntimeConfig.load().sources_enabled


@app.patch("/api/sources")
def patch_sources(body: dict[str, bool]) -> dict[str, bool]:
    config = RuntimeConfig.load()
    config.sources_enabled.update(body)
    config = RuntimeConfig.model_validate(config.model_dump())
    config.save()
    return config.sources_enabled


def _merge_source_options(config: RuntimeConfig, patch: dict[str, Any]) -> SourceOptions:
    """Deep-merge a partial source_options patch onto the existing config.

    Accepts ``{"deakin_talent": {"scrape_internships": false}}`` and only the
    listed fields change — anything not mentioned is preserved.
    """
    if not isinstance(patch, dict):
        raise HTTPException(status_code=400, detail="source_options must be an object")
    current = config.source_options.model_dump()
    for source_key, source_patch in patch.items():
        if source_key not in current:
            raise HTTPException(
                status_code=400, detail=f"Unknown source_options key '{source_key}'"
            )
        if not isinstance(source_patch, dict):
            raise HTTPException(
                status_code=400,
                detail=f"source_options.{source_key} must be an object",
            )
        current[source_key].update(source_patch)
    try:
        return SourceOptions.model_validate(current)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid source_options: {exc}") from exc


@app.get("/api/source-options")
def get_source_options() -> dict[str, Any]:
    return RuntimeConfig.load().source_options.model_dump()


@app.patch("/api/source-options")
def patch_source_options(body: dict[str, Any]) -> dict[str, Any]:
    config = RuntimeConfig.load()
    config.source_options = _merge_source_options(config, body)
    config.save()
    return config.source_options.model_dump()


@app.get("/api/scoring")
def get_scoring() -> dict[str, int]:
    return RuntimeConfig.load().scoring_weights.model_dump()


@app.patch("/api/scoring")
def patch_scoring(body: dict[str, Any]) -> dict[str, int]:
    config = RuntimeConfig.load()
    config.scoring_weights = config.scoring_weights.model_copy(update=body)
    config.save()
    return config.scoring_weights.model_dump()


@app.get("/api/filters")
def get_filters() -> dict[str, Any]:
    return RuntimeConfig.load().filter_rules.model_dump()


@app.patch("/api/filters")
def patch_filters(body: dict[str, Any]) -> dict[str, Any]:
    config = RuntimeConfig.load()
    config.filter_rules = config.filter_rules.model_copy(update=body)
    config.save()
    return config.filter_rules.model_dump()


# ---------------------------------------------------------------------------
# Role targets + student availability — the "what am I looking for" knobs
# ---------------------------------------------------------------------------

@app.get("/api/role-targets")
def get_role_targets() -> dict[str, Any]:
    config = RuntimeConfig.load()
    return {
        "role_targets": config.role_targets.model_dump(),
        "student_availability": config.student_availability.value,
        "availability_options": [s.value for s in StudentAvailability],
        "top_roles_count": config.top_roles_count,
    }


@app.patch("/api/role-targets")
def patch_role_targets(body: dict[str, Any]) -> dict[str, Any]:
    config = RuntimeConfig.load()
    if "role_targets" in body and isinstance(body["role_targets"], dict):
        config.role_targets = config.role_targets.model_copy(update=body["role_targets"])
    if "student_availability" in body:
        try:
            config.student_availability = StudentAvailability(body["student_availability"])
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown availability '{body['student_availability']}'",
            )
    if "top_roles_count" in body:
        try:
            val = int(body["top_roles_count"])
            if not (0 <= val <= 50):
                raise ValueError
            config.top_roles_count = val
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="top_roles_count must be an integer between 0 and 50 (0 = all)")
    config.save()
    return {
        "role_targets": config.role_targets.model_dump(),
        "student_availability": config.student_availability.value,
        "availability_options": [s.value for s in StudentAvailability],
        "top_roles_count": config.top_roles_count,
    }


# ---------------------------------------------------------------------------
# Target employers (a human-written vault file)
# ---------------------------------------------------------------------------

@app.get("/api/target-employers")
def get_target_employers() -> dict[str, Any]:
    path = get_settings().employers_target_path
    if not path.exists():
        return {"employers": [], "raw": ""}
    raw = path.read_text()
    employers: list[str] = []
    for line in raw.splitlines():
        stripped = line.strip()
        if stripped.startswith(("- ", "* ")):
            name = stripped[2:].strip()
            if name:
                employers.append(name)
        elif stripped and not stripped.startswith("#"):
            employers.append(stripped)
    return {"employers": employers, "raw": raw}


@app.patch("/api/target-employers")
def patch_target_employers(body: dict[str, Any]) -> dict[str, Any]:
    path = get_settings().employers_target_path
    if "raw" in body:
        content = body["raw"]
    elif isinstance(body.get("employers"), list):
        content = "\n".join(f"- {e}" for e in body["employers"]) + "\n"
    else:
        raise HTTPException(status_code=400, detail="Provide 'raw' string or 'employers' list")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content)
    return {"ok": True, "path": str(path)}


# ---------------------------------------------------------------------------
# Run control
# ---------------------------------------------------------------------------

@app.post("/api/run")
async def start_run(
    background_tasks: BackgroundTasks, body: dict[str, Any] | None = None
) -> dict[str, Any]:
    body = body or {}
    if _current_run["running"]:
        raise HTTPException(status_code=409, detail="A run is already in progress")

    date_str: str | None = body.get("date")
    if date_str and not _DATE_RE.match(date_str):
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")

    background_tasks.add_task(
        _do_run, bool(body.get("dry_run", False)), body.get("sources"), date_str
    )
    return {"ok": True, "message": "Run started"}


@app.get("/api/run/status")
def run_status() -> dict[str, Any]:
    return {
        "running": _current_run["running"],
        "started_at": _current_run["started_at"],
        "exit_code": _current_run["exit_code"],
        "log_lines": _current_run["log_lines"],
        "error": _current_run["error"],
    }


@app.delete("/api/run")
async def stop_run() -> dict[str, Any]:
    if not _current_run["running"]:
        raise HTTPException(status_code=409, detail="No run is in progress")
    proc: asyncio.subprocess.Process | None = _current_run.get("proc")
    if proc is not None:
        proc.terminate()
    _current_run["running"] = False
    _current_run["exit_code"] = -1
    _current_run["error"] = "Stopped by user"
    _current_run["proc"] = None
    return {"ok": True, "message": "Run stopped"}


# ---------------------------------------------------------------------------
# Application tracker — the job pipeline manager
# ---------------------------------------------------------------------------

def _application_payload(app: Application) -> dict[str, Any]:
    return {
        "id": app.id,
        "company": app.company,
        "title": app.title,
        "url": str(app.url),
        "location": app.location or None,
        "source": app.source.value if app.source else None,
        "score": app.score,
        "status": app.status.value,
        "notes": app.notes,
        "created_at": app.created_at.isoformat(),
        "updated_at": app.updated_at.isoformat(),
        "history": [
            {"status": h.status.value, "at": h.at.isoformat(), "note": h.note}
            for h in app.history
        ],
    }


def _job_from_body(body: dict[str, Any]) -> JobPosting:
    """Build a JobPosting from a tracker POST body (the UI's Job card shape)."""
    missing = [k for k in ("company", "title", "url") if not body.get(k)]
    if missing:
        raise HTTPException(
            status_code=400, detail=f"Missing required field(s): {', '.join(missing)}"
        )
    try:
        source = SourceName(body["source"]) if body.get("source") else SourceName.indeed
    except ValueError:
        source = SourceName.indeed
    try:
        visa = VisaStatus(body["visa_status"]) if body.get("visa_status") else VisaStatus.unclear
    except ValueError:
        visa = VisaStatus.unclear
    return JobPosting(
        title=body["title"],
        company=body["company"],
        location=body.get("location") or "",
        url=body["url"],
        source=source,
        visa=visa,
        score=int(body.get("score") or 0),
    )


@app.get("/api/tracker")
def tracker_list() -> dict[str, Any]:
    apps = tracker.load_applications()
    return {
        "applications": [_application_payload(a) for a in apps],
        "counts": tracker.pipeline_counts(apps),
    }


@app.post("/api/tracker")
def tracker_add(body: dict[str, Any]) -> dict[str, Any]:
    job = _job_from_body(body)
    status = ApplicationStatus.saved
    if body.get("status"):
        try:
            status = ApplicationStatus(body["status"])
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Unknown status '{body['status']}'")
    application, created = tracker.add_application(job, status=status)
    return {"created": created, "application": _application_payload(application)}


@app.patch("/api/tracker/{app_id}")
def tracker_update(app_id: str, body: dict[str, Any]) -> dict[str, Any]:
    status: ApplicationStatus | None = None
    if "status" in body and body["status"] is not None:
        try:
            status = ApplicationStatus(body["status"])
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Unknown status '{body['status']}'")
    updated = tracker.update_application(
        app_id,
        status=status,
        notes=body.get("notes"),
        note=body.get("note", ""),
    )
    if updated is None:
        raise HTTPException(status_code=404, detail=f"No tracked application '{app_id}'")
    return _application_payload(updated)


@app.delete("/api/tracker/{app_id}")
def tracker_delete(app_id: str) -> dict[str, Any]:
    if not tracker.delete_application(app_id):
        raise HTTPException(status_code=404, detail=f"No tracked application '{app_id}'")
    return {"ok": True}


@app.post("/api/tracker/integrity")
def tracker_integrity() -> dict[str, int]:
    """Dedup, normalize statuses, drop unrepairable records — career-ops' integrity pass."""
    return tracker.integrity_check()


# ---------------------------------------------------------------------------
# Chat endpoint
# ---------------------------------------------------------------------------

@app.post("/api/chat")
async def chat_endpoint(body: dict[str, Any]) -> dict[str, Any]:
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
    message = body.get("message")
    session_id = body.get("session_id")

    if not message:
        raise HTTPException(status_code=400, detail="message is required")

    # Get or create session
    if not session_id:
        session_id = str(uuid.uuid4())

    if session_id not in chat_sessions:
        chat_sessions[session_id] = ChatSession(session_id=session_id)

    session = chat_sessions[session_id]

    # Create tool registry and call Claude
    registry = ToolRegistry()
    settings = get_settings()

    try:
        response_text = await call_claude(
            session=session,
            user_message=message,
            registry=registry,
            settings=settings,
        )

        return {
            "response": response_text,
            "session_id": session_id,
            "tool_calls_used": session.tool_call_count,
            "tool_calls_remaining": 30 - session.tool_call_count,
        }

    except ValueError as e:
        if "Rate limit exceeded" in str(e):
            raise HTTPException(status_code=429, detail="Rate limit exceeded")
        raise HTTPException(status_code=400, detail=str(e))

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# ---------------------------------------------------------------------------
# Market insight — "what's the market actually doing for my role?"
# ---------------------------------------------------------------------------


def _insight_payload(insight: MarketInsight) -> dict[str, Any]:
    return insight.model_dump(mode="json")


def _latest_brief_jobs() -> list[JobPosting]:
    """Source of keyword-frequency input. Empty list is fine — generator handles it."""
    brief = store.latest_brief()
    return list(brief.top_roles) if brief else []


@app.get("/api/market-insight/latest")
def market_insight_latest() -> dict[str, Any]:
    insight = store.latest_insight()
    if insight is None:
        raise HTTPException(
            status_code=404,
            detail="No market insight yet — POST /api/market-insight/refresh to generate one.",
        )
    return _insight_payload(insight)


@app.get("/api/market-insight/{date_str}")
def market_insight_by_date(date_str: str) -> dict[str, Any]:
    if not _DATE_RE.match(date_str):
        raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD")
    insight = store.load_insight(date.fromisoformat(date_str))
    if insight is None:
        raise HTTPException(status_code=404, detail=f"No market insight for {date_str}")
    return _insight_payload(insight)


@app.post("/api/market-insight/refresh")
async def market_insight_refresh() -> dict[str, Any]:
    """Generate a fresh insight for today and persist it.

    Single-flight: concurrent callers share the same run rather than racing.
    """
    if _insight_refresh_lock.locked():
        # Wait for the in-flight one to finish, then return its result.
        async with _insight_refresh_lock:
            insight = store.latest_insight()
        if insight is None:
            raise HTTPException(status_code=500, detail="Refresh completed but no insight was persisted")
        return _insight_payload(insight)

    async with _insight_refresh_lock:
        config = RuntimeConfig.load()
        today = date.today()
        jobs = _latest_brief_jobs()
        # The Anthropic SDK is sync — push to a worker thread so we don't
        # block the event loop for the 20-40s the web_search loop can take.
        insight = await asyncio.to_thread(
            market_insight.generate_market_insight,
            target_date=today,
            jobs_for_frequency=jobs,
            config=config,
        )
        store.save_insight(insight)
    return _insight_payload(insight)


@app.post("/api/market-insight/ask")
async def market_insight_ask(body: dict[str, Any]) -> dict[str, Any]:
    question = (body or {}).get("question", "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="question is required")
    if len(question) > 500:
        raise HTTPException(status_code=400, detail="question must be ≤500 characters")

    config = RuntimeConfig.load()
    context = store.latest_insight()
    answer = await asyncio.to_thread(
        market_insight.ask_market,
        question,
        context=context,
        config=config,
    )
    return answer.model_dump(mode="json")


# ---------------------------------------------------------------------------
# Cookie sync (browser extension)
# ---------------------------------------------------------------------------

@app.post("/api/cookies")
def post_cookies(body: dict[str, Any]) -> dict[str, Any]:
    site = body.get("site", "")
    if site not in cookie_store.VALID_SITES:
        raise HTTPException(status_code=400, detail=f"Unknown site '{site}'. Valid: {sorted(cookie_store.VALID_SITES)}")
    cookies = body.get("cookies", [])
    if not isinstance(cookies, list):
        raise HTTPException(status_code=400, detail="cookies must be a list")
    cookie_store.set_cookies(site, cookies)
    return {"ok": True, "site": site, "count": len(cookies)}


@app.get("/api/cookies/status")
def get_cookies_status() -> dict[str, bool]:
    return cookie_store.status()


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

def run_server() -> None:
    port = int(os.environ.get("JOBBIRD_PORT", "8002"))
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    run_server()
