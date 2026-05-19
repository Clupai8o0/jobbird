"""Runtime-tunable configuration — source toggles, scoring weights, filter rules.

This is the behavioural-knobs layer, distinct from :class:`jobbird.config.Settings`
(which holds env/secrets like paths and API keys). Everything here is editable from
the UI and consumed by the pipeline on every run, so the dashboard's Sources,
Parameters, and Filters pages actually change what a run does.

Persisted as ``runtime_config.json`` at the project root.
"""

from __future__ import annotations

from enum import Enum
from pathlib import Path
from typing import Literal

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


# ── Per-source options ────────────────────────────────────────────────────────
#
# `sources_enabled` is the on/off switch — `source_options` is the per-source
# fine-tuning that lives alongside it. Each source that wants knobs gets its
# own sub-model here; everything else stays in the runtime config schema flat
# so the UI can edit it without bespoke serializers.


class DeakinTalentOptions(BaseModel):
    """Which sub-categories of DeakinTalent to scrape.

    All three categories live under the same ``/leap/jobs.html`` endpoint —
    each is just a different query-string filter. The user can correct the
    query strings from the UI if DeakinTalent's filter params change or once
    the Student Jobs section actually launches.
    """

    scrape_jobs: bool = True
    scrape_internships: bool = True
    # Student Jobs is a planned DeakinTalent section — wired in advance so
    # turning it on once it launches is a single UI toggle, no code change.
    scrape_student_jobs: bool = False

    # Query strings appended to ``/leap/jobs.html``. Empty = the default feed.
    # Best-guess values for the two non-default categories; user-editable via
    # the UI so we don't have to redeploy when DeakinTalent renames a param.
    jobs_query: str = ""
    internships_query: str = "?type=internship"
    student_jobs_query: str = "?type=student"


class SourceOptions(BaseModel):
    """Per-source granular options. Add a sub-model here when a source needs
    knobs beyond its single on/off toggle.
    """

    deakin_talent: DeakinTalentOptions = Field(default_factory=DeakinTalentOptions)


# ── LLM provider ───────────────────────────────────────────────────────────────
#
# The dashboard lets the user switch the LLM backing every Claude-shaped feature
# (job-fit one-liners, market insight, chat). One global provider/model is the
# default; per-feature overrides take precedence when set.
#
# API keys live here per the user's UX preference (Settings page editable);
# they're written to ``runtime_config.json`` rather than .env. That file is
# already gitignored and lives on the user's machine — same trust boundary as
# the keychain entries used elsewhere in the project.

ProviderName = Literal["anthropic", "openai", "gemini", "ollama"]

# Sensible defaults per provider. Picked from each vendor's current "general
# purpose" tier — user can override in the UI.
DEFAULT_MODELS: dict[str, str] = {
    "anthropic": "claude-sonnet-4-6",
    "openai": "gpt-4o-mini",
    "gemini": "gemini-2.0-flash",
    "ollama": "llama3.1",
}


class FeatureName(str, Enum):
    """Dashboard surfaces that consume LLM calls."""

    summary = "summary"           # claude_summary one-liners + today's action
    market_insight = "market_insight"  # web-search-backed market research
    chat = "chat"                 # tool-calling chat with the tracker


class FeatureLLMOverride(BaseModel):
    """Per-feature override. Either or both fields can be set; unset = inherit
    from the global default.
    """

    provider: ProviderName | None = None
    model: str | None = None


class LLMConfig(BaseModel):
    """Provider selection + credentials for every LLM-backed dashboard feature.

    Lookup order when a feature picks a model:
      1. Per-feature override (if provider/model set)
      2. Global default_provider / default_model
    """

    default_provider: ProviderName = "anthropic"
    default_model: str = DEFAULT_MODELS["anthropic"]

    # Credentials persisted to disk. Empty string == not configured.
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    gemini_api_key: str = ""
    # Ollama runs locally; host is configurable for remote/network instances.
    ollama_host: str = "http://localhost:11434"

    # Per-feature overrides — UI surfaces a dropdown per feature so the user
    # can mix providers (e.g. Gemini for chat, Claude for insights).
    feature_overrides: dict[str, FeatureLLMOverride] = Field(default_factory=dict)

    def resolve(self, feature: FeatureName | str) -> tuple[ProviderName, str]:
        """Return the (provider, model) tuple to use for ``feature``."""
        key = feature.value if isinstance(feature, FeatureName) else feature
        override = self.feature_overrides.get(key)
        provider: ProviderName = self.default_provider
        model: str = self.default_model
        if override is not None:
            if override.provider is not None:
                provider = override.provider
                # If they changed provider but didn't pick a model, fall back to
                # that provider's default — otherwise the global model name (a
                # Claude id, say) would be sent to OpenAI and 404.
                model = override.model or DEFAULT_MODELS.get(provider, model)
            if override.model is not None:
                model = override.model
        return provider, model

    def credential(self, provider: ProviderName) -> str:
        """Return the API key (or host, for Ollama) configured for a provider."""
        if provider == "anthropic":
            return self.anthropic_api_key
        if provider == "openai":
            return self.openai_api_key
        if provider == "gemini":
            return self.gemini_api_key
        if provider == "ollama":
            return self.ollama_host
        return ""


# ── Top-level config ───────────────────────────────────────────────────────────

def _default_sources_enabled() -> dict[str, bool]:
    """All sources are on by default *except* LinkedIn — it needs a cookie
    and the user has to explicitly opt in.
    """
    return {s.value: (s != SourceName.linkedin) for s in SourceName}


class RuntimeConfig(BaseModel):
    sources_enabled: dict[str, bool] = Field(default_factory=lambda: _default_sources_enabled())
    source_options: SourceOptions = Field(default_factory=SourceOptions)
    scoring_weights: ScoringWeights = Field(default_factory=ScoringWeights)
    filter_rules: FilterRules = Field(default_factory=FilterRules)
    role_targets: RoleTargets = Field(default_factory=RoleTargets)
    student_availability: StudentAvailability = StudentAvailability.in_study
    top_roles_count: int = Field(default=5, ge=0, le=50)
    llm: LLMConfig = Field(default_factory=LLMConfig)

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
