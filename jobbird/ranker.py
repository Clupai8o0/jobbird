from __future__ import annotations

import re
from datetime import date, timedelta
from pathlib import Path

from jobbird.models import JobPosting, StudentAvailability, VisaStatus
from jobbird.runtime_config import ScoringWeights


VISA_HINTS = re.compile(
    r"\b(international\s+students?|485\s+visa|visa\s+sponsorship|sponsor(s|ed)?\s+visas?|"
    r"open\s+to\s+international|will\s+sponsor)\b",
    re.I,
)

REMOTE_HINTS = re.compile(r"\b(remote|work\s+from\s+anywhere|anywhere\s+in\s+australia)\b", re.I)

GRAD_INTERN = re.compile(r"\b(graduate|intern|internship|junior)\b", re.I)

# Internship-specific — distinct from the broader GRAD_INTERN. Used by the
# on-break boost so we don't also boost "graduate" full-time roles.
INTERN_ONLY = re.compile(
    r"\b(intern(ship)?|vacation\s+program|summer\s+internship|winter\s+internship)\b",
    re.I,
)

# ── Salary extraction ──────────────────────────────────────────────────────────

# Matches: $65k, $65,000, $65k - $80k, $65,000 – $80,000, 65k pa, etc.
_SALARY_K = re.compile(
    r"\$\s*(\d{2,3})[kK](?:\s*[-–—]\s*\$?\s*(\d{2,3})[kK])?",
)
_SALARY_FULL = re.compile(
    r"\$\s*(\d{2,3}),(\d{3})(?:\s*[-–—]\s*\$?\s*(\d{2,3}),(\d{3}))?",
)
_SALARY_BARE_K = re.compile(
    r"\b(\d{2,3})[kK]\s*(?:[-–—]\s*(\d{2,3})[kK])?\s*(?:p\.?a\.?|per\s+(?:year|annum))",
    re.I,
)
_COMPETITIVE = re.compile(r"\b(competitive|market\s+rate|above\s+market)\b", re.I)


def extract_salary(text: str) -> str:
    """Return a human-readable salary label, or '' if nothing found."""
    m = _SALARY_K.search(text)
    if m:
        lo = int(m.group(1))
        hi = int(m.group(2)) if m.group(2) else None
        return f"${lo}k – ${hi}k" if hi and hi != lo else f"${lo}k"

    m = _SALARY_FULL.search(text)
    if m:
        lo = int(m.group(1)) * 1000 + int(m.group(2))
        if m.group(3) and m.group(4):
            hi = int(m.group(3)) * 1000 + int(m.group(4))
            lo_k, hi_k = round(lo / 1000), round(hi / 1000)
            return f"${lo_k}k – ${hi_k}k"
        return f"${round(lo / 1000)}k"

    m = _SALARY_BARE_K.search(text)
    if m:
        lo = int(m.group(1))
        hi = int(m.group(2)) if m.group(2) else None
        return f"${lo}k – ${hi}k" if hi and hi != lo else f"${lo}k p.a."

    if _COMPETITIVE.search(text):
        return "Competitive"

    return ""


# ── Employer target parsing ────────────────────────────────────────────────────

def parse_target_employers(path: Path) -> set[str]:
    if not path.exists():
        return set()
    out: set[str] = set()
    bullet_pat = re.compile(r"^-\s*\*\*?(.+?)\*\*?(?:\s*[—-].*)?$")
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = bullet_pat.match(line)
        if m:
            out.add(m.group(1).strip().lower())
            continue
        bare = line.lstrip("- ").split("—")[0].split("-")[0].strip()
        if bare:
            out.add(bare.lower())
    return out


# ── Scoring ────────────────────────────────────────────────────────────────────

def _infer_visa(text: str, current: VisaStatus) -> VisaStatus:
    if current != VisaStatus.unclear:
        return current
    if VISA_HINTS.search(text):
        if "485" in text.lower():
            return VisaStatus.accepts_485
        return VisaStatus.international_supported
    return current


def score_role(
    role: JobPosting,
    *,
    target_employers: set[str],
    today: date | None = None,
    weights: ScoringWeights | None = None,
    availability: StudentAvailability = StudentAvailability.in_study,
) -> int:
    today = today or date.today()
    weights = weights or ScoringWeights()
    text = f"{role.title}\n{role.snippet}"

    score = 0
    in_target = role.company.strip().lower() in target_employers
    if in_target:
        score += weights.target_employer

    if role.posted_date and (today - role.posted_date) <= timedelta(days=1):
        score += weights.recency_1day

    role.visa = _infer_visa(text, role.visa)
    if role.visa in (VisaStatus.accepts_485, VisaStatus.international_supported):
        score += weights.visa_support

    if GRAD_INTERN.search(role.title):
        score += weights.grad_title

    # Internship boost when the user is on break or post-study — they can take
    # on full-time summer/winter programs that the in-study cap would normally
    # rule out.
    if availability in (
        StudentAvailability.on_break,
        StudentAvailability.graduated,
    ) and INTERN_ONLY.search(role.title):
        score += weights.internship_boost_on_break

    if role.remote_friendly or REMOTE_HINTS.search(text):
        role.remote_friendly = True
        score += weights.remote_friendly

    if role.visa == VisaStatus.unclear and not in_target:
        score += weights.unclear_visa_penalty

    # Extract and attach salary label (no score effect — display only).
    if not role.salary_label:
        role.salary_label = extract_salary(text)

    return score


def rank(
    roles: list[JobPosting],
    *,
    target_employers: set[str],
    today: date | None = None,
    top_n: int = 5,
    weights: ScoringWeights | None = None,
    availability: StudentAvailability = StudentAvailability.in_study,
) -> list[JobPosting]:
    today = today or date.today()
    for role in roles:
        role.score = score_role(
            role,
            target_employers=target_employers,
            today=today,
            weights=weights,
            availability=availability,
        )

    # Primary: score DESC. Tie-break: most recent posted_date first, then None last.
    def _sort_key(r: JobPosting):
        recency = (today - r.posted_date).days if r.posted_date else 9999
        return (-r.score, recency)

    roles.sort(key=_sort_key)
    return roles if top_n == 0 else roles[:top_n]
