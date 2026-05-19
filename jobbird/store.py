"""Persistence for finished briefs — JSON sidecars and the run-history log.

The pipeline writes the human-facing Markdown into the Obsidian vault, but the
dashboard needs structured data. Rather than regex-parsing that Markdown back
out (brittle, and the vault may not even be present), every run also drops a
JSON copy of the :class:`~jobbird.models.Brief` here and appends a one-line
summary to ``run_history.jsonl``.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import structlog

from jobbird.config import Settings, get_settings
from jobbird.market_insight import MarketInsight
from jobbird.models import Brief

log = structlog.get_logger(__name__)

_RUN_LOG_NAME = "run_history.jsonl"


# ── Brief JSON sidecars ────────────────────────────────────────────────────────

def _briefs_dir(settings: Settings) -> Path:
    return settings.data_dir / "briefs"


def brief_json_path(target_date: date, settings: Settings | None = None) -> Path:
    return _briefs_dir(settings or get_settings()) / f"{target_date.isoformat()}.json"


def save_brief(brief: Brief, *, settings: Settings | None = None) -> Path:
    s = settings or get_settings()
    path = brief_json_path(brief.target_date, s)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(brief.model_dump_json(indent=2))
    return path


def load_brief(target_date: date, *, settings: Settings | None = None) -> Brief | None:
    path = brief_json_path(target_date, settings)
    if not path.exists():
        return None
    try:
        return Brief.model_validate_json(path.read_text())
    except Exception as exc:  # noqa: BLE001 — a corrupt sidecar shouldn't 500 the UI
        log.warning("store.load_brief_failed", path=str(path), error=str(exc))
        return None


def list_brief_dates(*, settings: Settings | None = None) -> list[date]:
    """All persisted brief dates, most recent first."""
    briefs_dir = _briefs_dir(settings or get_settings())
    if not briefs_dir.exists():
        return []
    dates: list[date] = []
    for f in briefs_dir.glob("*.json"):
        try:
            dates.append(date.fromisoformat(f.stem))
        except ValueError:
            continue
    return sorted(dates, reverse=True)


def latest_brief(*, settings: Settings | None = None) -> Brief | None:
    dates = list_brief_dates(settings=settings)
    return load_brief(dates[0], settings=settings) if dates else None


# ── Run-history log ────────────────────────────────────────────────────────────

def append_run_log(brief: Brief, *, settings: Settings | None = None) -> None:
    """Append a one-line JSON run summary to ``logs/run_history.jsonl``."""
    s = settings or get_settings()
    s.logs_dir.mkdir(parents=True, exist_ok=True)
    ok_sources = [n.value for n in brief.sources_run if n not in brief.sources_failed]
    entry = {
        "date": brief.target_date.isoformat(),
        "generated_at": brief.generated_at.isoformat(),
        "sources_ok": ok_sources,
        "sources_failed": [n.value for n in brief.sources_failed],
        "roles_found": brief.roles_before_filter,
        "roles_after_filter": brief.roles_after_filter,
        "top_score": brief.top_roles[0].score if brief.top_roles else 0,
        "runtime_seconds": round(brief.runtime_seconds, 2),
    }
    with (s.logs_dir / _RUN_LOG_NAME).open("a") as f:
        f.write(json.dumps(entry) + "\n")


# ── Market-insight sidecars ────────────────────────────────────────────────────
#
# Mirrors the brief layout: one JSON per date under data/insights/. Generated
# on-demand (and once per pipeline run if the day's snapshot is missing), so
# the UI's /insights page can render instantly from disk without re-calling
# the LLM on every page load.


def _insights_dir(settings: Settings) -> Path:
    return settings.data_dir / "insights"


def insight_json_path(target_date: date, settings: Settings | None = None) -> Path:
    return _insights_dir(settings or get_settings()) / f"{target_date.isoformat()}.json"


def save_insight(insight: MarketInsight, *, settings: Settings | None = None) -> Path:
    s = settings or get_settings()
    path = insight_json_path(insight.target_date, s)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(insight.model_dump_json(indent=2))
    return path


def load_insight(target_date: date, *, settings: Settings | None = None) -> MarketInsight | None:
    path = insight_json_path(target_date, settings)
    if not path.exists():
        return None
    try:
        return MarketInsight.model_validate_json(path.read_text())
    except Exception as exc:  # noqa: BLE001 — a corrupt sidecar shouldn't 500 the UI
        log.warning("store.load_insight_failed", path=str(path), error=str(exc))
        return None


def list_insight_dates(*, settings: Settings | None = None) -> list[date]:
    insights_dir = _insights_dir(settings or get_settings())
    if not insights_dir.exists():
        return []
    dates: list[date] = []
    for f in insights_dir.glob("*.json"):
        try:
            dates.append(date.fromisoformat(f.stem))
        except ValueError:
            continue
    return sorted(dates, reverse=True)


def latest_insight(*, settings: Settings | None = None) -> MarketInsight | None:
    dates = list_insight_dates(settings=settings)
    return load_insight(dates[0], settings=settings) if dates else None


def read_run_log(*, settings: Settings | None = None, limit: int = 60) -> list[dict]:
    """Return the most recent run-log entries (oldest → newest)."""
    s = settings or get_settings()
    log_file = s.logs_dir / _RUN_LOG_NAME
    if not log_file.exists():
        return []
    entries: list[dict] = []
    for line in log_file.read_text().splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            entries.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return entries[-limit:]
