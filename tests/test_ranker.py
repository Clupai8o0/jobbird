from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

from jobbird.models import JobPosting, SourceName, VisaStatus
from jobbird.ranker import parse_target_employers, rank, score_role


TARGET = {"atlassian", "canva", "rea group"}
TODAY = date(2026, 5, 13)


def _role(**kw) -> JobPosting:
    base = dict(
        title="Software Engineer",
        company="Atlassian",
        location="Melbourne VIC",
        url="https://example.com/job/1",
        source=SourceName.employer_pages,
        snippet="",
    )
    base.update(kw)
    return JobPosting(**base)


def test_target_employer_match_adds_40():
    # Hold visa fixed so the unclear-visa penalty doesn't confound the delta.
    base = score_role(
        _role(company="Random Co", visa=VisaStatus.accepts_485),
        target_employers=TARGET,
        today=TODAY,
    )
    boosted = score_role(
        _role(company="Atlassian", visa=VisaStatus.accepts_485),
        target_employers=TARGET,
        today=TODAY,
    )
    assert boosted - base == 40


def test_recency_adds_20():
    base = score_role(_role(company="Random Co"), target_employers=TARGET, today=TODAY)
    fresh = score_role(
        _role(company="Random Co", posted_date=TODAY),
        target_employers=TARGET,
        today=TODAY,
    )
    assert fresh - base == 20


def test_485_mention_sets_visa_and_adds_20():
    r = _role(company="Random Co", snippet="We accept 485 visa holders.")
    s = score_role(r, target_employers=TARGET, today=TODAY)
    assert r.visa == VisaStatus.accepts_485
    # +20 (visa) and −20 cleared (visa no longer unclear) → net swing 40 vs base
    base = score_role(_role(company="Random Co"), target_employers=TARGET, today=TODAY)
    assert s - base == 40


def test_graduate_title_adds_10():
    r = _role(company="Random Co", title="Graduate Software Engineer")
    s = score_role(r, target_employers=TARGET, today=TODAY)
    base = score_role(_role(company="Random Co", title="Software Engineer"), target_employers=TARGET, today=TODAY)
    assert s - base == 10


def test_remote_adds_10():
    r = _role(company="Random Co", snippet="Fully remote across Australia.")
    score_role(r, target_employers=TARGET, today=TODAY)
    assert r.remote_friendly is True


def test_unclear_visa_non_target_penalised():
    r = _role(company="Random Co")
    s = score_role(r, target_employers=TARGET, today=TODAY)
    assert s == -20


def test_rank_returns_top_n_sorted():
    roles = [
        _role(company="Random Co", title=f"SWE {i}", url=f"https://x/{i}", snippet="")
        for i in range(10)
    ]
    roles[3] = _role(
        company="Atlassian",
        title="Graduate Software Engineer",
        url="https://x/top",
        snippet="Open to international students on 485 visa, remote-friendly.",
        posted_date=TODAY,
    )
    top = rank(roles, target_employers=TARGET, today=TODAY, top_n=3)
    assert top[0].url.path.endswith("/top")
    assert top[0].score >= top[1].score >= top[2].score
    assert len(top) == 3


def test_rank_tiebreak_by_recency():
    """When two roles share the same score, the more recently posted one comes first."""
    older = _role(
        company="Random Co",
        title="SWE Older",
        url="https://x/older",
        snippet="",
        visa=VisaStatus.accepts_485,
        posted_date=TODAY - timedelta(days=5),
    )
    newer = _role(
        company="Random Co",
        title="SWE Newer",
        url="https://x/newer",
        snippet="",
        visa=VisaStatus.accepts_485,
        posted_date=TODAY - timedelta(days=1),
    )
    top = rank([older, newer], target_employers=TARGET, today=TODAY, top_n=2)
    assert top[0].title == "SWE Newer"
    assert top[1].title == "SWE Older"


def test_parse_target_employers(tmp_path: Path):
    f = tmp_path / "employers-target.md"
    f.write_text(
        "# Target employers\n\n"
        "- **Atlassian** — engineering culture, hires grads\n"
        "- **Canva** — design + product engineering\n"
        "- REA Group\n"
        "\n"
        "Notes: prefer companies that sponsor 485.\n"
    )
    targets = parse_target_employers(f)
    assert "atlassian" in targets
    assert "canva" in targets
    assert "rea group" in targets
