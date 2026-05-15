from __future__ import annotations

from datetime import date, datetime, timezone
from pathlib import Path

from jobbird.config import Settings
from jobbird.models import (
    Brief,
    Event,
    Hackathon,
    JobPosting,
    SourceName,
    VisaStatus,
)
from jobbird.writer import (
    _upsert_daily_note_line,
    brief_path,
    daily_note_path,
    render_brief_markdown,
    write_brief,
)


def _fake_brief() -> Brief:
    return Brief(
        generated_at=datetime(2026, 5, 13, 6, 45, tzinfo=timezone.utc),
        target_date=date(2026, 5, 13),
        sources_run=[SourceName.indeed, SourceName.employer_pages],
        sources_failed=[SourceName.seek],
        roles_before_filter=42,
        roles_after_filter=7,
        runtime_seconds=12.34,
        top_roles=[
            JobPosting(
                title="Graduate Software Engineer",
                company="Atlassian",
                location="Melbourne (Hybrid)",
                posted_date=date(2026, 5, 12),
                snippet="Build Jira features.",
                url="https://example.com/atlassian/123",
                source=SourceName.employer_pages,
                visa=VisaStatus.accepts_485,
                remote_friendly=False,
                score=85,
                why_this_one="Backend role, target employer, accepts 485 grads.",
                salary_label="$75k – $90k",
            ),
        ],
        events=[
            Event(
                title="MelbJS",
                organizer="MelbJS",
                start=datetime(2026, 5, 20, 18, 30),
                location="Melbourne",
                url="https://example.com/melbjs",
                source=SourceName.meetup,
            )
        ],
        hackathons=[
            Hackathon(
                title="GovHack 2026",
                organizer="GovHack",
                start=date(2026, 6, 5),
                end=date(2026, 6, 7),
                location="Melbourne",
                url="https://example.com/govhack",
                source=SourceName.eventbrite,
            )
        ],
        today_action="Apply to Graduate Software Engineer at Atlassian — closes Friday.",
        linkedin_search="[Run this search](https://www.linkedin.com/jobs/search/?keywords=graduate+software+engineer&f_TPR=r86400)",
    )


def test_render_includes_required_sections():
    md = render_brief_markdown(_fake_brief())
    assert md.startswith("---\n")
    assert "type: job-brief" in md
    assert "# Job Brief —" in md
    assert "## Today's one action" in md
    assert "## Top roles (1)" in md
    assert "### Atlassian — Graduate Software Engineer" in md
    assert "[score: 85]" in md
    assert "accepts 485" in md
    assert "## Events (next 14 days)" in md
    assert "MelbJS" in md
    assert "## Hackathons (next 60 days)" in md
    assert "GovHack 2026" in md
    assert "## Manual LinkedIn search" in md
    assert "## Run diagnostics" in md
    assert "Sources that failed: seek" in md
    assert "**Salary:** $75k – $90k" in md


def test_render_handles_empty_sections():
    brief = _fake_brief()
    brief.top_roles = []
    brief.events = []
    brief.hackathons = []
    md = render_brief_markdown(brief)
    assert "No roles passed the filter today." in md
    assert "None worth surfacing this week." in md
    assert "None worth surfacing." in md


def test_write_brief_creates_files_and_is_idempotent(tmp_path: Path):
    settings = Settings(vault_path=tmp_path)
    brief = _fake_brief()

    path = write_brief(brief, settings=settings)
    assert path == brief_path(brief.target_date, settings)
    assert path.exists()

    note = daily_note_path(brief.target_date, settings)
    assert note.exists()
    contents = note.read_text()
    assert "🎯 Job brief" in contents
    assert contents.count("🎯 Job brief") == 1

    # Run again — overwrite, do not duplicate.
    brief.today_action = "Skip the brief today — nothing scores above 60."
    write_brief(brief, settings=settings)
    contents = note.read_text()
    assert contents.count("🎯 Job brief") == 1
    assert "Skip the brief today" in path.read_text()


def test_upsert_preserves_existing_daily_note_content():
    existing = "# Tuesday 13 May 2026\n\n- went for a run\n- coffee with Sam\n"
    pointer = "- [[2026-05-13-job-brief|🎯 Job brief]] — apply to X"
    updated = _upsert_daily_note_line(existing, pointer)
    assert "went for a run" in updated
    assert "coffee with Sam" in updated
    assert pointer in updated
