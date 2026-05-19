from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from jobbird.models import Event, Hackathon, JobPosting, SourceName, SourceResult
from jobbird.pipeline import (
    _collect,
    _events_within,
    _hackathons_within,
    build_brief,
    select_sources,
)
from jobbird.runtime_config import RuntimeConfig


# ── Source selection ───────────────────────────────────────────────────────────

def test_select_sources_explicit_subset_overrides_config():
    config = RuntimeConfig()
    config.sources_enabled = {s.value: False for s in SourceName}  # all off
    sources = select_sources(config, subset=[SourceName.seek, SourceName.indeed])
    assert [s.name for s in sources] == [SourceName.seek, SourceName.indeed]


def test_select_sources_honours_config_toggles():
    config = RuntimeConfig()
    config.sources_enabled["indeed"] = False
    config.sources_enabled["meetup"] = False
    selected = {s.name for s in select_sources(config)}
    assert SourceName.indeed not in selected
    assert SourceName.meetup not in selected
    assert SourceName.seek in selected


# ── Collection helpers ─────────────────────────────────────────────────────────

def test_collect_flattens_results():
    job = JobPosting(
        title="SWE", company="X", location="Melbourne",
        url="https://e.com/1", source=SourceName.seek,
    )
    results = [
        SourceResult(name=SourceName.seek, ok=True, jobs=[job]),
        SourceResult(name=SourceName.meetup, ok=True),
    ]
    jobs, events, hacks = _collect(results)
    assert jobs == [job]
    assert events == [] and hacks == []


def test_events_within_horizon_and_sorted():
    now = datetime.now(timezone.utc)
    soon = Event(
        title="Soon", organizer="A", start=now + timedelta(days=2),
        url="https://e.com/a", source=SourceName.meetup,
    )
    later = Event(
        title="Later", organizer="B", start=now + timedelta(days=5),
        url="https://e.com/b", source=SourceName.meetup,
    )
    too_far = Event(
        title="TooFar", organizer="C", start=now + timedelta(days=99),
        url="https://e.com/c", source=SourceName.meetup,
    )
    within = _events_within([later, too_far, soon], 14)
    assert [e.title for e in within] == ["Soon", "Later"]


def test_hackathons_within_horizon():
    today = date.today()
    near = Hackathon(
        title="Near", organizer="A", start=today + timedelta(days=10),
        url="https://e.com/a", source=SourceName.eventbrite,
    )
    far = Hackathon(
        title="Far", organizer="B", start=today + timedelta(days=200),
        url="https://e.com/b", source=SourceName.eventbrite,
    )
    assert [h.title for h in _hackathons_within([far, near], 60)] == ["Near"]


# ── End-to-end orchestration (no network: empty source subset) ─────────────────

async def test_build_brief_with_no_sources_produces_empty_brief():
    brief = await build_brief(
        date(2026, 5, 15), config=RuntimeConfig(), source_subset=[]
    )
    assert brief.target_date == date(2026, 5, 15)
    assert brief.sources_run == []
    assert brief.sources_failed == []
    assert brief.roles_before_filter == 0
    assert brief.roles_after_filter == 0
    assert brief.top_roles == []
    assert brief.all_roles == []
    assert brief.runtime_seconds >= 0
