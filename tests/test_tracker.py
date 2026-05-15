from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from jobbird import tracker
from jobbird.config import Settings
from jobbird.models import Application, ApplicationStatus, JobPosting, SourceName, VisaStatus


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        vault_path=tmp_path / "vault",
        data_dir=tmp_path / "data",
        logs_dir=tmp_path / "logs",
    )


def _job(company: str = "Atlassian", title: str = "Graduate Software Engineer") -> JobPosting:
    return JobPosting(
        title=title,
        company=company,
        location="Melbourne VIC",
        url="https://example.com/job/1",
        source=SourceName.seek,
        visa=VisaStatus.accepts_485,
        score=72,
    )


def test_add_application_creates_and_is_idempotent(tmp_path: Path):
    settings = _settings(tmp_path)

    app, created = tracker.add_application(_job(), settings=settings)
    assert created is True
    assert app.status == ApplicationStatus.saved
    assert app.company == "Atlassian"
    assert len(app.history) == 1

    # Re-tracking the same role doesn't duplicate it.
    again, created_again = tracker.add_application(_job(), settings=settings)
    assert created_again is False
    assert again.id == app.id
    assert len(tracker.load_applications(settings=settings)) == 1


def test_update_status_appends_history(tmp_path: Path):
    settings = _settings(tmp_path)
    app, _ = tracker.add_application(_job(), settings=settings)

    updated = tracker.update_application(
        app.id, status=ApplicationStatus.applied, note="submitted via Seek", settings=settings
    )
    assert updated is not None
    assert updated.status == ApplicationStatus.applied
    assert len(updated.history) == 2
    assert updated.history[-1].note == "submitted via Seek"
    assert updated.updated_at >= updated.created_at


def test_update_notes_only_does_not_touch_history(tmp_path: Path):
    settings = _settings(tmp_path)
    app, _ = tracker.add_application(_job(), settings=settings)

    updated = tracker.update_application(app.id, notes="recruiter call Friday", settings=settings)
    assert updated is not None
    assert updated.notes == "recruiter call Friday"
    assert len(updated.history) == 1


def test_update_missing_returns_none(tmp_path: Path):
    assert tracker.update_application("deadbeef", status=ApplicationStatus.offer,
                                     settings=_settings(tmp_path)) is None


def test_delete_application(tmp_path: Path):
    settings = _settings(tmp_path)
    app, _ = tracker.add_application(_job(), settings=settings)

    assert tracker.delete_application(app.id, settings=settings) is True
    assert tracker.load_applications(settings=settings) == []
    assert tracker.delete_application(app.id, settings=settings) is False


def test_pipeline_counts(tmp_path: Path):
    settings = _settings(tmp_path)
    a, _ = tracker.add_application(_job("Canva", "Backend Engineer"), settings=settings)
    tracker.add_application(_job("Linktree", "Grad Engineer"), settings=settings)
    tracker.update_application(a.id, status=ApplicationStatus.rejected, settings=settings)

    counts = tracker.pipeline_counts(tracker.load_applications(settings=settings))
    assert counts["total"] == 2
    assert counts["rejected"] == 1
    assert counts["saved"] == 1
    assert counts["open"] == 1  # the rejected one is no longer open


def test_integrity_merges_duplicates_and_normalizes(tmp_path: Path):
    settings = _settings(tmp_path)
    now = datetime(2026, 5, 14, 9, 0, tzinfo=timezone.utc)

    # Two records for the same role (same company+title) with different ids,
    # plus one record with a bogus status — written straight to disk to
    # simulate hand-edited / corrupted tracker data.
    dup_a = Application.from_job(_job(), status=ApplicationStatus.saved).model_dump(mode="json")
    dup_b = Application.from_job(_job(), status=ApplicationStatus.interview).model_dump(mode="json")
    dup_b["id"] = "differentid01"
    bogus = Application.from_job(_job("Canva", "Backend Engineer")).model_dump(mode="json")
    bogus["status"] = "ghosted"  # not a canonical status
    bogus["created_at"] = now.isoformat()
    bogus["updated_at"] = now.isoformat()

    tracker.tracker_path(settings).parent.mkdir(parents=True, exist_ok=True)
    tracker.tracker_path(settings).write_text(json.dumps([dup_a, dup_b, bogus]))

    report = tracker.integrity_check(settings=settings)
    assert report["total_before"] == 3
    assert report["duplicates_merged"] == 1
    assert report["statuses_normalized"] == 1
    assert report["total_after"] == 2

    apps = tracker.load_applications(settings=settings)
    by_company = {a.company: a for a in apps}
    # Merge keeps the most-advanced status.
    assert by_company["Atlassian"].status == ApplicationStatus.interview
    # Bogus status normalized to saved.
    assert by_company["Canva"].status == ApplicationStatus.saved


def test_load_skips_unparseable_records(tmp_path: Path):
    settings = _settings(tmp_path)
    good = Application.from_job(_job()).model_dump(mode="json")
    tracker.tracker_path(settings).parent.mkdir(parents=True, exist_ok=True)
    tracker.tracker_path(settings).write_text(json.dumps([good, {"id": "broken"}]))

    apps = tracker.load_applications(settings=settings)
    assert len(apps) == 1
    assert apps[0].company == "Atlassian"
