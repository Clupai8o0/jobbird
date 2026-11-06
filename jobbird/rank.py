"""Score jobs 0-100 against the user's profile and "what I want" note, one LLM call per batch."""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from datetime import date

from jobbird.llm import first_json

BATCH = 15
# 15 replies plus Haiku's thinking used 3,665 of a 4,000-token budget on 6 Nov 2026, and longer batches came back cut
# off (unscored). Keep room to spare.
MAX_TOKENS = 8000
SYSTEM = (
    "You screen LinkedIn jobs for one candidate. Score each job 0-100 for how worth applying it is: "
    "fit with their skills and level, whether they are eligible (visa, citizenship, location), "
    "and how realistic an interview is. Be strict: 70+ means apply today. "
    "A job that breaks a rule under 'When they can work' scores 10 or less. "
    "Follow their 'what I want' note: a job that breaks a rule under 'My words' or 'Confirmed' scores 10 or less; "
    "items under 'Learned' are soft leanings that move a score, not hard rules. "
    "Write each reason to the candidate, as 'you'. When the start date or hours decide the score, say so in the reason "
    "(\"starts in February, during your study term\"). "
    'Reply with only a JSON array: [{"id": "<job id>", "score": <int>, "reason": "<one short sentence>"}].'
)
DESC_CHARS = 1500
EXTRA_CHARS = 800
# Postings say who can apply near the end (all 13 citizenship no's on 12 Oct had it past character 2,100), often
# inside long run-on text with no full stops, so the ranker also gets a short window around each later mention.
# Most important first, so a minor hit can't use up the room before a citizenship line.
WHO_CAN_APPLY = [re.compile(p, re.I) for p in (
    r"citizen",
    r"permanent residen",
    r"clearance|\bNV-?[12]\b",
    r"work(ing)? rights|right to work|eligible to work|visa|sponsor",
    # Start dates decide the user's [availability] rules. "may" only counts before a year: it is usually a verb.
    r"\b(start|begin|commenc)\w*(\W+\w+){0,5}?\W+(20\d\d|(january|february|march|april|june|july|august|september"
    r"|october|november|december)\b|may\W+20\d\d)|immediate(ly)?\W+start|start\w*\W+(immediately|asap)"
    r"|\b20\d\d\W+intake|intake(\W+\w+){0,3}?\W+20\d\d",
    r"graduat\w*\W+((in|between|from|by|within)\b|(\w+\W+){0,3}20\d\d)|\b20\d\d graduates",
    r"years?['’]?\s+(\w+(-\w+)*\s+){0,3}experience",
    r"(?-i:\bPR\b)",  # capitals only, and after the rest: "open a PR" is common in software postings
    r"\bsenior\b",
    # Last, so hours can't crowd out seniority; full-time/part-time is already in the job's header line.
    r"\d+(\.\d+)?\W*(hours?|hrs?)(\W+(a|per|each|every)\W+|\s*/\s*)(week|wk|fortnight)|\d\W+days?\W+(a|per)\W+week|\bfixed[- ]term\b",
)]
BEFORE, AFTER, PER_PATTERN, JOIN = 60, 160, 2, " ... "
OVERLAP = 40  # the later scan starts a little before the cut, so a word split by it is still found


def brief(description: str) -> str:
    """The start of a posting, plus short windows from later on about who can apply (most important first)."""
    head, rest = description[:DESC_CHARS], description[DESC_CHARS - OVERLAP:]
    pieces: list[str] = []
    taken: list[tuple[int, int]] = []
    size = 0
    for pattern in WHO_CAN_APPLY:
        added = 0
        for hit in pattern.finditer(rest):
            room = EXTRA_CHARS - size - len(JOIN) * bool(pieces)
            if added == PER_PATTERN or room < 60:
                break
            if hit.end() <= OVERLAP or any(a <= hit.start() < b for a, b in taken):
                continue  # already in the head, or in an earlier window
            start = max(0, hit.start() - min(BEFORE, room // 4))
            end = min(len(rest), hit.end() + AFTER, start + room)
            piece = " ".join(rest[start:end].split())
            taken.append((start, end))
            pieces.append(piece)
            size += len(piece) + len(JOIN) * (len(pieces) > 1)
            added += 1
    return head + ("\n[Later in the posting] " + JOIN.join(pieces) if pieces else "")


def build_prompt(profile: str, jobs: list[Mapping], taste: str = "", availability: Sequence[str] = (),
                 today: date | None = None) -> str:
    lines = [f"Today is {(today or date.today()).isoformat()}.", "",
             "# Candidate profile", profile.strip() or "(no profile given: judge on level and location only)", ""]
    if rules := [r.strip() for r in availability if r.strip()]:
        lines += ["# When they can work", *(f"- {r}" for r in rules), ""]
    if taste.strip():
        lines += ["# What they want", taste.strip(), ""]
    lines.append("# Jobs")
    for job in jobs:
        lines += [
            f"## id: {job['id']}",
            f"{job['title']} at {job['company']} ({job['location']}, {job['workplace'] or 'workplace n/a'}, "
            f"{(job.get('employment') or 'employment type n/a').replace('_', ' ')})",
            f"Applicants: {job['applicants'] if job['applicants'] is not None else 'n/a'}. Salary: {job['salary'] or 'n/a'}",
            brief(job["description"] or ""),
            "",
        ]
    return "\n".join(lines)


def parse_scores(text: str) -> dict[str, tuple[int, str]]:
    out: dict[str, tuple[int, str]] = {}
    for row in first_json(text, list) or []:
        if not isinstance(row, dict) or "id" not in row or row.get("score") is None:
            continue
        try:
            score = max(0, min(100, int(row["score"])))
        except (TypeError, ValueError):
            continue
        out[str(row["id"])] = (score, str(row.get("reason", "")))
    return out


def rank(
    jobs: list[Mapping],
    profile: str,
    ask: Callable[[str, str], str],
    on_batch: Callable[[dict[str, tuple[int, str]]], None] | None = None,
    taste: str = "",
    availability: Sequence[str] = (),
) -> dict[str, tuple[int, str]]:
    """Return {job id: (score, reason)}. ``ask(system, prompt)`` calls the LLM; ``on_batch`` saves as it goes."""
    scores: dict[str, tuple[int, str]] = {}
    for i in range(0, len(jobs), BATCH):
        batch = jobs[i : i + BATCH]
        ids = {str(job["id"]) for job in batch}
        reply = parse_scores(ask(SYSTEM, build_prompt(profile, batch, taste, availability)))
        batch_scores = {k: v for k, v in reply.items() if k in ids}
        if on_batch:
            on_batch(batch_scores)
        scores.update(batch_scores)
    return scores
