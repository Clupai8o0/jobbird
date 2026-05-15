from __future__ import annotations

import re
from pathlib import Path

import structlog

from jobbird.models import JobPosting
from jobbird.runtime_config import FilterRules

log = structlog.get_logger(__name__)


# Locations that always survive the city block — remote work or Melbourne itself.
REMOTE_OK_PHRASES = ("remote", "anywhere in australia", "australia-wide", "australia wide")

# Title fragments that mark a role as an internship (case-insensitive substring).
# Used to bypass content filters that would otherwise hide unpaid programs.
INTERNSHIP_TITLE_FRAGMENTS = (
    "intern",
    "internship",
    "vacation program",
    "summer program",
    "winter program",
)

UNPAID_HINT = re.compile(
    r"\b(unpaid|volunteer|honorary|no\s+pay|stipend\s+only|expense\s+reimburse(d|ment))\b",
    re.I,
)


def _is_internship_title(title: str) -> bool:
    low = title.lower()
    return any(frag in low for frag in INTERNSHIP_TITLE_FRAGMENTS)


def _compile_visa_patterns(patterns: list[str]) -> list[re.Pattern[str]]:
    """Compile the visa/clearance regexes, skipping any that don't compile.

    The patterns are user-editable from the UI, so a typo shouldn't crash a run.
    """
    compiled: list[re.Pattern[str]] = []
    for pat in patterns:
        try:
            compiled.append(re.compile(pat, re.I))
        except re.error as exc:
            log.warning("filter.bad_visa_pattern", pattern=pat, error=str(exc))
    return compiled


def _title_blocked(title: str, blocked_titles: list[str]) -> bool:
    lower = title.lower()
    return any(phrase.lower() in lower for phrase in blocked_titles)


def _description_blocked(text: str, patterns: list[re.Pattern[str]]) -> bool:
    return any(p.search(text) for p in patterns)


def _location_blocked(location: str, blocked_locations: list[str]) -> bool:
    loc_lower = location.lower()
    if any(p in loc_lower for p in REMOTE_OK_PHRASES):
        return False
    if "melbourne" in loc_lower:
        return False
    return any(city.lower() in loc_lower for city in blocked_locations)


def parse_applications_log(path: Path) -> set[str]:
    """Extract company|title dedup keys from the applications.md vault file.

    Tolerant of formatting drift — the file is human-written. Looks for lines
    that contain "<company> — <title>" or "<title> at <company>" or "<title> @
    <company>". Anything we can't confidently parse is skipped silently; this
    function is for dedup, not bookkeeping.
    """
    if not path.exists():
        return set()
    keys: set[str] = set()
    em_dash_pat = re.compile(r"-\s*\*\*?(.+?)\*\*?\s*[—-]\s*(.+?)(?:\s*[-–—].*)?$")
    at_pat = re.compile(r"(.+?)\s+(?:at|@)\s+(.+?)(?:\s*[-–—].*)?$", re.I)
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = em_dash_pat.match(line)
        if m:
            company, title = m.group(1), m.group(2)
        else:
            m2 = at_pat.match(line.lstrip("- ").strip())
            if not m2:
                continue
            title, company = m2.group(1), m2.group(2)
        keys.add(f"{company.strip().lower()}|{title.strip().lower()}")
    return keys


def filter_roles(
    roles: list[JobPosting],
    *,
    already_applied: set[str] | None = None,
    rules: FilterRules | None = None,
    allow_unpaid_internships: bool = True,
) -> list[JobPosting]:
    """Reject definitely-wrong roles. The point is suppression, not perfection.

    ``rules`` come from the runtime config (UI-editable); when omitted the
    built-in defaults apply, which keeps the function usable in tests.

    ``allow_unpaid_internships``: when ``True`` (the default), roles whose title
    is an internship are kept even when the description mentions unpaid /
    volunteer work — the user has opted in and the salary label tells them
    what to expect. When ``False``, unpaid internships are filtered out.
    """
    already_applied = already_applied or set()
    rules = rules or FilterRules()
    visa_patterns = _compile_visa_patterns(rules.visa_block_patterns)

    keep: list[JobPosting] = []
    seen: set[str] = set()
    for role in roles:
        text = f"{role.title}\n{role.snippet}"
        is_internship = _is_internship_title(role.title)
        reason: str | None = None
        if _title_blocked(role.title, rules.blocked_titles):
            reason = "title_blocked"
        elif _description_blocked(text, visa_patterns):
            reason = "visa_or_clearance_required"
        elif _location_blocked(role.location, rules.blocked_locations) and not role.remote_friendly:
            reason = "wrong_city"
        elif (
            not allow_unpaid_internships
            and is_internship
            and UNPAID_HINT.search(text)
        ):
            reason = "unpaid_internship"
        elif role.dedup_key() in already_applied:
            reason = "already_applied"
        elif role.dedup_key() in seen:
            reason = "duplicate"

        if reason:
            log.debug("filter.reject", company=role.company, title=role.title, reason=reason)
            continue
        seen.add(role.dedup_key())
        keep.append(role)
    return keep
