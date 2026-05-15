"""Runtime-tunable configuration — source toggles, scoring weights, filter rules.

This is the behavioural-knobs layer, distinct from :class:`jobbird.config.Settings`
(which holds env/secrets like paths and API keys). Everything here is editable from
the UI and consumed by the pipeline on every run, so the dashboard's Sources,
Parameters, and Filters pages actually change what a run does.

Persisted as ``runtime_config.json`` at the project root.
"""

from __future__ import annotations

from pathlib import Path

import structlog
from pydantic import BaseModel, Field, model_validator

from jobbird.models import SourceName, StudentAvailability

log = structlog.get_logger(__name__)

CONFIG_FILE = Path(__file__).parent.parent / "runtime_config.json"


# ── Role targeting ─────────────────────────────────────────────────────────────

# Defaults: Samridh's SWE grad/intern shape. These are what scrapers query
# when the user hasn't customized — every job board's URL builder reads from
# the same list so flipping a title here changes every source's queries.

_DEFAULT_JOB_TITLES = [
    "graduate software engineer",
    "junior software engineer",
    "software engineer intern",
    "associate software engineer",
]

# Discovered when the user is on_break / graduated — full-time-friendly,
# longer-term internship/full-time programs.
_DEFAULT_INTERNSHIP_TITLES = [
    "software engineering intern",
    "summer internship software",
    "winter internship software",
    "engineering intern",
    "vacation program software",  # AU corporate vacation programs
    "internship software developer",
    "unpaid internship software",  # surface, then user decides; filter does the gating
]

_DEFAULT_EVENT_KEYWORDS = [
    "software-engineering",
    "tech-meetup",
    "python",
    "javascript",
    "AI machine learning",
]

_DEFAULT_HACKATHON_KEYWORDS = [
    "hackathon",
    "student hackathon",
    "ai hackathon",
    "code jam",
]


class RoleTargets(BaseModel):
    """What kinds of roles/events the user wants to discover.

    Plumbed into every source's URL builder so a single edit changes every
    scraper's queries — Seek, Indeed, GradConnection, LinkedIn, Eventbrite,
    Luma, Devpost all read from here.
    """

    job_titles: list[str] = Field(default_factory=lambda: list(_DEFAULT_JOB_TITLES))
    internship_titles: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_INTERNSHIP_TITLES)
    )
    event_keywords: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_EVENT_KEYWORDS)
    )
    hackathon_keywords: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_HACKATHON_KEYWORDS)
    )
    # Whether to fetch remote/international hackathons in addition to Melbourne ones.
    include_remote_hackathons: bool = True
    # Whether unpaid/educational internships should bypass the salary filter.
    allow_unpaid_internships: bool = True


# ── Scoring ────────────────────────────────────────────────────────────────────

class ScoringWeights(BaseModel):
    """Point values added (or subtracted) by the ranker. See jobbird.ranker."""

    target_employer: int = 40
    recency_1day: int = 20
    visa_support: int = 20
    grad_title: int = 10
    remote_friendly: int = 10
    unclear_visa_penalty: int = -20
    # Applied when the role's title looks like an internship AND the user is
    # on_break or graduated (i.e., not capped by the 48hr/fortnight rule).
    internship_boost_on_break: int = 25


# ── Filtering ──────────────────────────────────────────────────────────────────

# Title fragments marking non-SWE / non-PR-pathway roles. Substring-matched
# case-insensitively, so they stay broad on purpose.
_DEFAULT_BLOCKED_TITLES = [
    "web developer",
    "wordpress developer",
    "shopify developer",
    "wix",
    "squarespace",
    "it support",
    "help desk",
    "service desk",
    "web designer",
]

# Capital-city names rejected unless the role is remote or Melbourne-based.
_DEFAULT_BLOCKED_LOCATIONS = [
    "sydney",
    "brisbane",
    "perth",
    "adelaide",
    "canberra",
    "hobart",
    "darwin",
]

# Case-insensitive regex patterns. Each is matched against title + snippet; a hit
# rejects the role. They are deliberately precise — a passing mention like
# "Australian citizens welcome" must NOT trip them.
_DEFAULT_VISA_BLOCK_PATTERNS = [
    r"\b(must|required to)\s+(be\s+an?\s+)?australian\s+citizen",
    r"\baustralian\s+citizenship\s+(is\s+)?(required|mandatory|essential)",
    r"\bpermanent\s+residen(t|cy)\s+(is\s+)?(required|mandatory|essential)",
    r"\bmust\s+(hold|have)\s+(permanent\s+residency|pr)\b",
    r"\bbaseline\s+(security\s+)?clearance",
    r"\bnv1\b|\bnv2\b|\btss\b\s+clearance",
    r"\bsecurity\s+clearance\s+(is\s+)?(required|mandatory|essential)",
]


class FilterRules(BaseModel):
    blocked_titles: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_BLOCKED_TITLES)
    )
    blocked_locations: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_BLOCKED_LOCATIONS)
    )
    visa_block_patterns: list[str] = Field(
        default_factory=lambda: list(_DEFAULT_VISA_BLOCK_PATTERNS)
    )


# ── Top-level config ───────────────────────────────────────────────────────────

def _default_sources_enabled() -> dict[str, bool]:
    """All sources are on by default *except* LinkedIn — it needs a cookie
    and the user has to explicitly opt in.
    """
    return {s.value: (s != SourceName.linkedin) for s in SourceName}


class RuntimeConfig(BaseModel):
    sources_enabled: dict[str, bool] = Field(default_factory=lambda: _default_sources_enabled())
    scoring_weights: ScoringWeights = Field(default_factory=ScoringWeights)
    filter_rules: FilterRules = Field(default_factory=FilterRules)
    role_targets: RoleTargets = Field(default_factory=RoleTargets)
    student_availability: StudentAvailability = StudentAvailability.in_study

    @model_validator(mode="after")
    def _reconcile_sources(self) -> "RuntimeConfig":
        """Keep ``sources_enabled`` in lock-step with the SourceName enum.

        Backfills sources added since the file was written (default on) and drops
        keys for sources that no longer exist.
        """
        defaults = _default_sources_enabled()
        self.sources_enabled = {
            name: self.sources_enabled.get(name, default)
            for name, default in defaults.items()
        }
        return self

    def enabled_source_names(self) -> list[str]:
        """SourceName values that are currently switched on, in enum order."""
        return [s.value for s in SourceName if self.sources_enabled.get(s.value, True)]

    # ── Persistence ────────────────────────────────────────────────────────────

    @classmethod
    def load(cls, path: Path = CONFIG_FILE) -> "RuntimeConfig":
        if path.exists():
            try:
                return cls.model_validate_json(path.read_text())
            except Exception as exc:  # noqa: BLE001 — corrupt file falls back to defaults
                log.warning("runtime_config.load_failed", path=str(path), error=str(exc))
        return cls()

    def save(self, path: Path = CONFIG_FILE) -> None:
        path.write_text(self.model_dump_json(indent=2))
