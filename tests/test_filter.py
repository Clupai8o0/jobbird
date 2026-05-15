from __future__ import annotations

from pathlib import Path

from jobbird.filter import filter_roles, parse_applications_log
from jobbird.models import JobPosting, SourceName


def _role(**kw) -> JobPosting:
    base = dict(
        title="Graduate Software Engineer",
        company="Atlassian",
        location="Melbourne VIC",
        url="https://example.com/job/1",
        source=SourceName.indeed,
        snippet="",
    )
    base.update(kw)
    return JobPosting(**base)


def test_blocks_web_developer_titles():
    roles = [
        _role(title="WordPress Developer"),
        _role(title="Shopify Developer"),
        _role(title="Help Desk Analyst"),
        _role(title="Web Designer"),
        _role(title="Senior Software Engineer"),  # should survive
    ]
    out = filter_roles(roles)
    assert len(out) == 1
    assert out[0].title == "Senior Software Engineer"


def test_does_not_block_software_developer():
    out = filter_roles([_role(title="Software Developer")])
    assert len(out) == 1


def test_blocks_citizen_pr_required():
    roles = [
        _role(snippet="Applicants must be an Australian citizen."),
        _role(snippet="Permanent residency is required for this role."),
        _role(snippet="Baseline security clearance required."),
        _role(snippet="Australian citizens welcome to apply."),  # passing mention — keep
    ]
    out = filter_roles(roles)
    assert len(out) == 1
    assert "welcome" in out[0].snippet


def test_blocks_wrong_city_unless_remote():
    roles = [
        _role(title="SWE A", company="A", location="Sydney NSW"),
        _role(title="SWE B", company="B", location="Brisbane QLD", remote_friendly=True),
        _role(title="SWE C", company="C", location="Melbourne VIC"),
        _role(title="SWE D", company="D", location="Remote, Australia-wide"),
    ]
    out = filter_roles(roles)
    titles = [r.title for r in out]
    assert "SWE A" not in titles
    assert set(titles) == {"SWE B", "SWE C", "SWE D"}


def test_dedup_within_run():
    roles = [
        _role(title="Graduate SWE", company="Canva", url="https://a"),
        _role(title="graduate swe", company="canva", url="https://b"),
    ]
    out = filter_roles(roles)
    assert len(out) == 1


def test_skips_already_applied():
    applied = {"canva|graduate software engineer"}
    out = filter_roles(
        [
            _role(title="Graduate Software Engineer", company="Canva"),
            _role(title="Backend Engineer", company="Canva"),
        ],
        already_applied=applied,
    )
    assert len(out) == 1
    assert out[0].title == "Backend Engineer"


def test_parse_applications_log(tmp_path: Path):
    f = tmp_path / "applications.md"
    f.write_text(
        "# Applications\n\n"
        "- **Atlassian** — Graduate Software Engineer — submitted 2026-04-01\n"
        "- **REA Group** — Backend Engineer\n"
        "Backend Engineer at Canva — 2026-04-10\n"
        "\n"
        "Some prose that should not match.\n"
    )
    keys = parse_applications_log(f)
    assert "atlassian|graduate software engineer" in keys
    assert "rea group|backend engineer" in keys
    assert "canva|backend engineer" in keys
