"""Settings: secrets from .env, preferences from jobbird.toml and the user's own data/me.toml.

jobbird.toml is shared and holds defaults that suit anyone. Each user's own choices (what to search for, when they
can work) go in data/me.toml, which is git-ignored. Its tables override jobbird.toml key by key.
"""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_dotenv(path: Path) -> None:
    """Put KEY=VALUE lines from ``path`` into os.environ without overriding real env vars."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


@dataclass
class SearchPrefs:
    titles: list[str]
    locations: list[str]
    posted_limit: str = "week"
    max_items: int = 25
    experience_levels: list[str] = field(default_factory=list)
    workplace_types: list[str] = field(default_factory=list)
    employment_types: list[str] = field(default_factory=list)
    easy_apply_only: bool = False


@dataclass
class PeoplePrefs:
    titles: list[str] = field(default_factory=list)
    max_items: int = 10
    same_location: bool = True


@dataclass
class LLMPrefs:
    provider: str = "anthropic"
    model: str = "claude-haiku-5-5"
    effort: str = ""  # anthropic: low / medium / high; "" uses the model's default


# Model test (14 Oct 2026): Opus 5.5 at its default effort wrote the best and truest CVs (about $0.12 each);
# Haiku 5.5 ranked jobs best and cheapest, so [llm] stays on Haiku.
CV_MODEL = "claude-opus-5-5"


@dataclass
class BudgetPrefs:
    monthly_usd: float = 10.0
    warn_at: float = 0.8  # share of monthly_usd


@dataclass
class Config:
    search: SearchPrefs
    people: PeoplePrefs
    llm: LLMPrefs
    cv: LLMPrefs
    budget: BudgetPrefs
    apify_token: str
    profile_path: Path | None
    db_path: Path
    taste_path: Path
    facts_path: Path
    availability: list[str] = field(default_factory=list)  # [availability] rules: when the owner can work

    def profile_text(self) -> str:
        if self.profile_path and self.profile_path.exists():
            return self.profile_path.read_text()
        return ""


def merge(base: dict, mine: dict) -> dict:
    """``base`` with ``mine`` on top: tables merge key by key, anything else is replaced."""
    out = dict(base)
    for key, value in mine.items():
        out[key] = merge(out[key], value) if isinstance(value, dict) and isinstance(out.get(key), dict) else value
    return out


def load(root: Path = ROOT) -> Config:
    load_dotenv(root / ".env")
    raw = tomllib.loads((root / "jobbird.toml").read_text())
    mine = Path(os.environ.get("JOBBIRD_ME") or root / "data" / "me.toml").expanduser()
    if mine.exists():
        raw = merge(raw, tomllib.loads(mine.read_text()))
    profile = os.environ.get("PROFILE_PATH")
    search, people = SearchPrefs(**raw["search"]), PeoplePrefs(**raw.get("people", {}))
    # 0 means "no limit" to the actors, which the budget check can't price.
    if search.max_items < 1 or people.max_items < 1:
        raise ValueError("max_items in jobbird.toml must be 1 or more")
    return Config(
        search=search,
        people=people,
        llm=LLMPrefs(**raw.get("llm", {})),
        cv=LLMPrefs(**{"model": CV_MODEL, **raw.get("cv", {})}),
        budget=BudgetPrefs(**raw.get("budget", {})),
        apify_token=os.environ.get("APIFY_TOKEN", ""),
        profile_path=Path(profile).expanduser() if profile else None,
        db_path=Path(os.environ.get("JOBBIRD_DB") or root / "data" / "jobbird.db"),
        taste_path=Path(os.environ.get("JOBBIRD_TASTE") or root / "data" / "taste.md"),
        facts_path=Path(os.environ.get("JOBBIRD_FACTS") or root / "data" / "facts.md"),
        availability=[str(r) for r in raw.get("availability", {}).get("rules", [])],
    )
