from __future__ import annotations

import random
from urllib.parse import urlencode

import structlog

from jobbird.config import get_settings
from jobbird.models import Event, Hackathon, JobPosting


log = structlog.get_logger(__name__)


SYSTEM_ROLE_LINER = (
    "You write one short, direct sentence per job posting (≤20 words). No marketing "
    "language — no 'exciting', 'great opportunity', 'world-class'. State why the role "
    "fits the candidate, using the profile context. If the fit is weak, say so plainly."
)

SYSTEM_TODAY_ACTION = (
    "You pick the single best action for Samridh's day, given a ranked list of roles, "
    "events, and hackathons. Output exactly one sentence. If nothing scores above 60, "
    "or the top role is a clear stretch, instead say to skip the brief and what to do "
    "with that time. Be willing to say 'nothing today' — that is the point."
)


LINKEDIN_QUERY_ROTATION = [
    "graduate software engineer Australia past 24 hours",
    "{target} software engineer Melbourne",
    "Deakin alum software engineer Melbourne",
    "junior software engineer Melbourne 485 visa",
    "software engineer intern Melbourne",
]


def _read_profile() -> str:
    s = get_settings()
    try:
        return s.profile_path.read_text()
    except FileNotFoundError:
        log.warning("claude_summary.profile_missing", path=str(s.profile_path))
        return "(profile file not found — describe Samridh as a 3rd-year CS student at Deakin University, Melbourne, looking for graduate or intern SWE roles, ideally with 485 visa support)"


def _client():
    """Return an Anthropic client, or None if API key is missing."""
    s = get_settings()
    if not s.anthropic_api_key:
        log.warning("claude_summary.no_api_key")
        return None
    try:
        from anthropic import Anthropic
    except ImportError:
        log.error("claude_summary.anthropic_not_installed")
        return None
    return Anthropic(api_key=s.anthropic_api_key)


def _short_text(message) -> str:
    for block in getattr(message, "content", []) or []:
        if getattr(block, "type", "") == "text":
            return block.text.strip()
    return ""


def write_role_oneliner(role: JobPosting, profile: str | None = None) -> str:
    client = _client()
    if client is None:
        return ""
    profile = profile if profile is not None else _read_profile()
    settings = get_settings()
    prompt = (
        f"PROFILE:\n{profile}\n\n"
        f"ROLE: {role.title} at {role.company}\n"
        f"LOCATION: {role.location}\n"
        f"SNIPPET: {role.snippet or '(no description scraped)'}\n\n"
        "One sentence, ≤20 words, on why this fits — or why it's a weak fit."
    )
    try:
        msg = client.messages.create(
            model=settings.claude_model,
            max_tokens=120,
            system=SYSTEM_ROLE_LINER,
            messages=[{"role": "user", "content": prompt}],
        )
    except Exception as exc:  # noqa: BLE001
        log.warning("claude_summary.role_failed", company=role.company, error=str(exc))
        return ""
    return _short_text(msg)


def annotate_roles(roles: list[JobPosting]) -> None:
    profile = _read_profile()
    for role in roles:
        if role.why_this_one:
            continue
        role.why_this_one = write_role_oneliner(role, profile=profile)


def write_today_action(
    roles: list[JobPosting],
    events: list[Event],
    hackathons: list[Hackathon],
) -> str:
    client = _client()
    if not roles and not events and not hackathons:
        return "Nothing scraped today — skip the brief, focus on outreach or coursework."
    if client is None:
        # Fallback: deterministic pick of the top role if it scores well.
        if roles and roles[0].score >= 60:
            r = roles[0]
            return f"Apply to {r.title} at {r.company}."
        return "Skip the brief today — nothing scores above 60."

    settings = get_settings()
    role_lines = "\n".join(
        f"- [{r.score}] {r.title} at {r.company} ({r.location}) — {r.url}" for r in roles
    ) or "(no roles)"
    event_lines = "\n".join(
        f"- {e.title} ({e.start.date()}) — {e.organizer}" for e in events[:5]
    ) or "(no events)"
    hack_lines = "\n".join(
        f"- {h.title} ({h.start}) — {h.organizer}" for h in hackathons[:5]
    ) or "(no hackathons)"

    prompt = (
        f"TOP ROLES:\n{role_lines}\n\nEVENTS:\n{event_lines}\n\nHACKATHONS:\n{hack_lines}\n\n"
        "Pick the single best action for today, one sentence. If nothing is worth it, say to skip."
    )
    try:
        msg = client.messages.create(
            model=settings.claude_model,
            max_tokens=160,
            system=SYSTEM_TODAY_ACTION,
            messages=[{"role": "user", "content": prompt}],
        )
    except Exception as exc:  # noqa: BLE001
        log.warning("claude_summary.today_action_failed", error=str(exc))
        if roles and roles[0].score >= 60:
            r = roles[0]
            return f"Apply to {r.title} at {r.company}."
        return "Skip the brief today — nothing scores above 60."
    return _short_text(msg) or "Skip the brief today — nothing scores above 60."


def build_linkedin_search(target_employers: list[str] | None = None) -> str:
    template = random.choice(LINKEDIN_QUERY_ROTATION)
    if "{target}" in template:
        target = random.choice(target_employers) if target_employers else "Atlassian"
        keywords = template.format(target=target)
    else:
        keywords = template
    qs = urlencode({"keywords": keywords, "f_TPR": "r86400"})
    url = f"https://www.linkedin.com/jobs/search/?{qs}"
    return f"[Run this search]({url}) — `{keywords}`"
