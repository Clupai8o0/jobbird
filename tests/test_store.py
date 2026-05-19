from __future__ import annotations

from datetime import date, datetime, timezone
from pathlib import Path

from jobbird import store
from jobbird.config import Settings
from jobbird.models import Brief, JobPosting, SourceName, VisaStatus


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        vault_path=tmp_path / "vault",
        data_dir=tmp_path / "data",
        logs_dir=tmp_path / "logs",
    )


def _brief(target: date, *, score: int = 70) -> Brief:
    return Brief(
        generated_at=datetime(2026, 5, 13, 6, 45, tzinfo=timezone.utc),
        target_date=target,
        sources_run=[SourceName.seek],
        sources_failed=[],
        roles_before_filter=10,
        roles_after_filter=4,
        runtime_seconds=12.3,
        top_roles=[
            JobPosting(
                title="Graduate Software Engineer",
                company="Atlassian",
                location="Melbourne VIC",
                url="https://example.com/job/1",
                source=SourceName.seek,
                visa=VisaStatus.accepts_485,
                score=score,
            )
        ],
        events=[],
        hackathons=[],
        today_action="Apply to the Atlassian role.",
        linkedin_search="search text",
    )


def test_save_and_load_brief_round_trip(tmp_path: Path):
    settings = _settings(tmp_path)
    brief = _brief(date(2026, 5, 13))

    path = store.save_brief(brief, settings=settings)
    assert path.exists()

    loaded = store.load_brief(date(2026, 5, 13), settings=settings)
    assert loaded is not None
    assert loaded.target_date == brief.target_date
    assert loaded.top_roles[0].company == "Atlassian"
    assert loaded.top_roles[0].visa == VisaStatus.accepts_485
    # Old briefs without all_roles still load — field defaults to [].
    assert loaded.all_roles == []


def test_brief_persists_all_roles_when_present(tmp_path: Path):
    settings = _settings(tmp_path)
    brief = _brief(date(2026, 5, 13))
    extra = JobPosting(
        title="Junior Backend Engineer",
        company="Canva",
        location="Sydney NSW",
        url="https://example.com/job/2",
        source=SourceName.seek,
        visa=VisaStatus.international_supported,
        score=55,
    )
    brief.all_roles = list(brief.top_roles) + [extra]

    store.save_brief(brief, settings=settings)
    loaded = store.load_brief(date(2026, 5, 13), settings=settings)
    assert loaded is not None
    assert [j.company for j in loaded.all_roles] == ["Atlassian", "Canva"]


def test_load_missing_brief_returns_none(tmp_path: Path):
    assert store.load_brief(date(2026, 1, 1), settings=_settings(tmp_path)) is None


def test_list_brief_dates_is_sorted_desc(tmp_path: Path):
    settings = _settings(tmp_path)
    for d in (date(2026, 5, 10), date(2026, 5, 13), date(2026, 5, 11)):
        store.save_brief(_brief(d), settings=settings)
    assert store.list_brief_dates(settings=settings) == [
        date(2026, 5, 13),
        date(2026, 5, 11),
        date(2026, 5, 10),
    ]


def test_latest_brief(tmp_path: Path):
    settings = _settings(tmp_path)
    assert store.latest_brief(settings=settings) is None
    store.save_brief(_brief(date(2026, 5, 10)), settings=settings)
    store.save_brief(_brief(date(2026, 5, 14)), settings=settings)
    latest = store.latest_brief(settings=settings)
    assert latest is not None and latest.target_date == date(2026, 5, 14)


def test_run_log_append_and_read(tmp_path: Path):
    settings = _settings(tmp_path)
    assert store.read_run_log(settings=settings) == []

    store.append_run_log(_brief(date(2026, 5, 13), score=88), settings=settings)
    store.append_run_log(_brief(date(2026, 5, 14), score=42), settings=settings)

    entries = store.read_run_log(settings=settings)
    assert len(entries) == 2
    assert entries[0]["date"] == "2026-05-13"
    assert entries[0]["top_score"] == 88
    assert entries[1]["sources_ok"] == ["seek"]
    assert entries[1]["sources_failed"] == []
