"""Tests for the new role-targeting + study-period machinery."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from jobbird.filter import filter_roles
from jobbird.models import JobPosting, SourceName, StudentAvailability
from jobbird.pipeline import _gradconnection_pages, _job_queries_for, _source_kwargs
from jobbird.ranker import score_role
from jobbird.runtime_config import RoleTargets, RuntimeConfig, ScoringWeights


# ─── Pipeline query selection ──────────────────────────────────────────────────


def test_job_queries_skip_internships_in_study():
    targets = RoleTargets(
        job_titles=["graduate software engineer"],
        internship_titles=["summer internship software"],
    )
    qs = _job_queries_for(targets, StudentAvailability.in_study)
    assert qs == ["graduate software engineer"]


def test_job_queries_include_internships_on_break():
    targets = RoleTargets(
        job_titles=["graduate software engineer"],
        internship_titles=["summer internship software"],
    )
    qs = _job_queries_for(targets, StudentAvailability.on_break)
    assert qs == ["graduate software engineer", "summer internship software"]


def test_job_queries_dedup_case_insensitive():
    targets = RoleTargets(
        job_titles=["Graduate SWE"],
        internship_titles=["graduate swe", "intern"],
    )
    qs = _job_queries_for(targets, StudentAvailability.on_break)
    assert qs == ["Graduate SWE", "intern"]


def test_gradconnection_drops_internships_when_graduated():
    pages = _gradconnection_pages(StudentAvailability.graduated)
    assert all("internships" not in p for p in pages)
    assert any("graduate-jobs" in p for p in pages)


def test_gradconnection_keeps_internships_on_break():
    assert any(
        "internships" in p for p in _gradconnection_pages(StudentAvailability.on_break)
    )


def test_source_kwargs_routes_role_targets():
    config = RuntimeConfig()
    config.role_targets = RoleTargets(
        job_titles=["graduate swe"],
        internship_titles=["summer internship"],
        event_keywords=["python"],
        hackathon_keywords=["ai hackathon"],
        include_remote_hackathons=True,
    )
    config.student_availability = StudentAvailability.on_break

    kwargs = _source_kwargs(config)
    assert kwargs[SourceName.indeed]["queries"] == ["graduate swe", "summer internship"]
    # Seek slug-encodes spaces
    assert kwargs[SourceName.seek]["queries"] == [
        "graduate-swe",
        "summer-internship",
    ]
    assert kwargs[SourceName.luma]["hackathon_keywords"] == ["ai hackathon"]
    assert kwargs[SourceName.luma]["include_remote"] is True
    assert kwargs[SourceName.devpost]["online_only"] is True
    assert kwargs[SourceName.eventbrite]["event_queries"] == ["python"]
    assert kwargs[SourceName.eventbrite]["hackathon_queries"] == ["ai hackathon"]


# ─── Ranker: internship boost ──────────────────────────────────────────────────


TARGET: set[str] = set()


def _role(**kw) -> JobPosting:
    base = dict(
        title="Software Engineering Intern",
        company="Random Co",
        location="Melbourne VIC",
        url="https://example.com/x",
        source=SourceName.indeed,
        snippet="",
    )
    base.update(kw)
    return JobPosting(**base)


def test_internship_boost_only_when_on_break():
    today = date(2026, 5, 15)
    weights = ScoringWeights()
    role_a = _role()
    role_b = _role()

    s_in_study = score_role(
        role_a,
        target_employers=TARGET,
        today=today,
        weights=weights,
        availability=StudentAvailability.in_study,
    )
    s_on_break = score_role(
        role_b,
        target_employers=TARGET,
        today=today,
        weights=weights,
        availability=StudentAvailability.on_break,
    )
    assert s_on_break - s_in_study == weights.internship_boost_on_break


def test_internship_boost_does_not_apply_to_full_time_grad():
    today = date(2026, 5, 15)
    weights = ScoringWeights()
    base = _role(title="Graduate Software Engineer")
    cmp = _role(title="Graduate Software Engineer")
    s_in_study = score_role(
        base,
        target_employers=TARGET,
        today=today,
        weights=weights,
        availability=StudentAvailability.in_study,
    )
    s_on_break = score_role(
        cmp,
        target_employers=TARGET,
        today=today,
        weights=weights,
        availability=StudentAvailability.on_break,
    )
    # No internship in the title → no boost difference.
    assert s_on_break == s_in_study


# ─── Filter: unpaid-internship toggle ──────────────────────────────────────────


def _filter_role(**kw) -> JobPosting:
    base = dict(
        title="Software Engineering Intern",
        company="OpenCo",
        location="Melbourne VIC",
        url="https://example.com/x",
        source=SourceName.indeed,
        snippet="",
    )
    base.update(kw)
    return JobPosting(**base)


def test_unpaid_internship_blocked_when_disallowed():
    role = _filter_role(snippet="Unpaid internship — gain hands-on experience.")
    out = filter_roles([role], allow_unpaid_internships=False)
    assert out == []


def test_unpaid_internship_kept_when_allowed():
    role = _filter_role(snippet="Unpaid internship — gain hands-on experience.")
    out = filter_roles([role], allow_unpaid_internships=True)
    assert len(out) == 1


def test_unpaid_filter_doesnt_touch_non_internships():
    role = _filter_role(
        title="Senior Software Engineer",
        snippet="Unpaid mention elsewhere shouldn't drop a full-time role.",
    )
    out = filter_roles([role], allow_unpaid_internships=False)
    assert len(out) == 1


# ─── RuntimeConfig round-trip ──────────────────────────────────────────────────


def test_runtime_config_persists_role_targets(tmp_path: Path):
    path = tmp_path / "runtime_config.json"
    config = RuntimeConfig()
    config.role_targets.job_titles = ["my-custom-title"]
    config.role_targets.allow_unpaid_internships = False
    config.student_availability = StudentAvailability.on_break
    config.save(path)

    reloaded = RuntimeConfig.load(path)
    assert reloaded.role_targets.job_titles == ["my-custom-title"]
    assert reloaded.role_targets.allow_unpaid_internships is False
    assert reloaded.student_availability == StudentAvailability.on_break


def test_linkedin_default_off():
    config = RuntimeConfig()
    assert config.sources_enabled["linkedin"] is False
    # But everything else is on by default
    other_keys = [k for k in config.sources_enabled if k != "linkedin"]
    assert all(config.sources_enabled[k] for k in other_keys)
