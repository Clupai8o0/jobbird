"""The UI edits scoring weights and filter rules; these confirm the pipeline
actually consumes them rather than ignoring them in favour of hardcoded values.
"""

from __future__ import annotations

from datetime import date

from jobbird.filter import filter_roles
from jobbird.models import JobPosting, SourceName, VisaStatus
from jobbird.ranker import score_role
from jobbird.runtime_config import FilterRules, ScoringWeights


def _role(**kw) -> JobPosting:
    base = dict(
        title="Software Engineer",
        company="Some Co",
        location="Melbourne VIC",
        url="https://example.com/job/1",
        source=SourceName.seek,
        snippet="",
    )
    base.update(kw)
    return JobPosting(**base)


# ── Filter rules ───────────────────────────────────────────────────────────────

def test_custom_blocked_title_is_respected():
    rules = FilterRules(blocked_titles=["data entry"])
    roles = [_role(title="Data Entry Clerk"), _role(title="Software Engineer")]
    kept = filter_roles(roles, rules=rules)
    assert [r.title for r in kept] == ["Software Engineer"]


def test_default_rules_apply_when_none_given():
    # "web designer" is a built-in default block.
    assert filter_roles([_role(title="Web Designer")]) == []


def test_custom_blocked_location_is_respected():
    rules = FilterRules(blocked_locations=["geelong"])
    roles = [
        _role(title="A", location="Geelong VIC"),
        _role(title="B", location="Melbourne VIC"),
    ]
    assert [r.title for r in filter_roles(roles, rules=rules)] == ["B"]


# ── Scoring weights ────────────────────────────────────────────────────────────

def test_custom_target_employer_weight_is_respected():
    weights = ScoringWeights(target_employer=100)
    score = score_role(
        _role(company="Atlassian", visa=VisaStatus.accepts_485),
        target_employers={"atlassian"},
        today=date(2026, 5, 13),
        weights=weights,
    )
    base = score_role(
        _role(company="Random Co", visa=VisaStatus.accepts_485),
        target_employers={"atlassian"},
        today=date(2026, 5, 13),
        weights=weights,
    )
    assert score - base == 100


def test_default_weights_apply_when_none_given():
    score = score_role(
        _role(company="Atlassian", visa=VisaStatus.accepts_485),
        target_employers={"atlassian"},
        today=date(2026, 5, 13),
    )
    base = score_role(
        _role(company="Random Co", visa=VisaStatus.accepts_485),
        target_employers={"atlassian"},
        today=date(2026, 5, 13),
    )
    assert score - base == ScoringWeights().target_employer
