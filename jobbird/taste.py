"""The owner's "what I want" note, and how jobbird learns it from yes/no answers.

The note has three parts:
* My words: written by the owner. jobbird never changes it.
* Confirmed: rules the owner said yes to at a check-in ("stop showing embedded roles?").
* Learned: soft leanings jobbird rewrites from the owner's answers. It never cuts a whole area on its own;
  that needs a check-in.
"""

from __future__ import annotations

import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

from jobbird.llm import first_json

SECTIONS = ("My words", "Confirmed", "Learned")
MAX_LEARNED = 10
MAX_RULE = 300  # characters in a check-in question or rule
DESC_CHARS = 300

TEMPLATE = """# What I want

jobbird reads this before ranking jobs. Edit "My words" freely: jobbird never changes it.
"Confirmed" holds rules you said yes to at a check-in. jobbird rewrites "Learned" from your yes/no answers.

## My words

## Confirmed

## Learned
"""

# One-tap reasons for a "no". The words are what the learner sees.
NO_REASONS = {
    "1": "not my field",
    "2": "too senior",
    "3": "location",
    "4": "company",
    "5": "visa or eligibility",
    "6": "pay",
    "7": "other",
}

SYSTEM = (
    "You keep a short note of what one job seeker wants, learned from the jobs they said yes or no to. "
    "You get their current note and their new answers. Reply with only a JSON object: "
    '{"learned": ["<short leaning>", ...], "check_ins": [{"question": "<yes/no question>", "rule": "<rule line>"}]}. '
    f"'learned' is the whole new Learned section: at most {MAX_LEARNED} short lines, each backed by at least two "
    "answers; repeat the earlier lines that still hold. Lines are soft leanings (\"leans away from embedded roles\"), never "
    "hard cuts, and never contradict My words or Confirmed. "
    "Add a check-in only when four or more 'no' answers share a pattern that would cut a whole area "
    "(a field, a seniority, a place, a kind of company). 'question' asks the owner in plain words, for example "
    "\"You skipped 6 embedded roles. Stop showing embedded roles?\"; 'rule' is the line to add if they say yes. "
    "Never repeat a rule that is already confirmed, declined or waiting. 'check_ins' is [] when there is nothing to ask."
)


@dataclass
class CheckIn:
    question: str
    rule: str


def load(path: Path) -> str:
    """The note at ``path``, created from the template the first time."""
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(TEMPLATE)
    return path.read_text()


def sections(note: str) -> dict[str, str]:
    """{section name: body} for the ``## `` sections in ``note``."""
    out: dict[str, str] = {}
    name = None
    for line in note.splitlines():
        if line.startswith("## "):
            name = line[3:].strip()
            out[name] = ""
        elif name is not None:
            out[name] += line + "\n"
    return {k: v.strip() for k, v in out.items()}


def set_section(note: str, name: str, body: str) -> str:
    """Replace the body of section ``name``, adding the section at the end if it is missing."""
    lines = note.splitlines()
    start = next((i for i, line in enumerate(lines) if line.startswith("## ") and line[3:].strip() == name), None)
    new = [f"## {name}", "", *([body.strip(), ""] if body.strip() else [])]
    if start is None:
        return note.rstrip() + "\n\n" + "\n".join(new)
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    return "\n".join(lines[:start] + new + lines[end:]).rstrip() + "\n"


def add_confirmed(note: str, rule: str) -> str:
    body = sections(note).get("Confirmed", "")
    line = f"- {one_line(rule)}"
    if line in body.splitlines():
        return note
    return set_section(note, "Confirmed", (body + "\n" if body else "") + line)


def one_line(text: str, limit: int = MAX_RULE) -> str:
    """LLM text that goes into the note: one line (a newline could start a new section) and short."""
    return " ".join(text.split())[:limit]


def build_prompt(note: str, answers: list[Mapping], declined: list[str]) -> str:
    lines = ["# Current note", note.strip(), "", "# Declined check-ins (never ask again)"]
    lines += [f"- {rule}" for rule in declined] or ["(none)"]
    lines += ["", "# New answers"]
    for a in answers:
        tag = " (wildcard: outside their usual picks)" if a["wildcard"] else ""
        lines += [
            f"- {a['verdict'].upper()}{tag}: {a['title']} at {a['company']} ({a['location']})",
            f"  reason: {a['reason'] or 'none given'}",
            f"  {(a['description'] or '')[:DESC_CHARS].replace(chr(10), ' ')}",
        ]
    return "\n".join(lines)


def parse_update(text: str, known_rules: set[str]) -> tuple[list[str] | None, list[CheckIn]]:
    """(learned lines, new check-ins) from the LLM reply. Learned is None when the reply has no list for it."""
    data = first_json(text, dict) or {}
    raw = data.get("learned")
    learned = None
    if isinstance(raw, list):
        learned = [line for x in raw if isinstance(x, str) and (line := one_line(x).lstrip("- ").strip())]
        if raw and not learned:  # only junk lines: unusable, so the answers are tried again next time
            learned = None
    known = {r.strip().lower() for r in known_rules}
    check_ins = []
    raw_check_ins = data.get("check_ins")
    for item in raw_check_ins if isinstance(raw_check_ins, list) else []:
        if not isinstance(item, dict):
            continue
        question, rule = item.get("question"), item.get("rule")
        if not (isinstance(question, str) and isinstance(rule, str)):
            continue
        question, rule = one_line(question), one_line(rule)
        if question and rule and rule.lower() not in known:
            check_ins.append(CheckIn(question, rule))
            known.add(rule.lower())
    return (learned[:MAX_LEARNED] if learned is not None else None), check_ins


def learn(
    note: str,
    answers: list[Mapping],
    known_rules: set[str],
    declined: list[str],
    ask: Callable[[str, str], str],
) -> tuple[str, list[CheckIn]] | None:
    """New note with Learned rewritten, plus check-ins to put to the owner. None if the reply was unusable."""
    learned, check_ins = parse_update(ask(SYSTEM, build_prompt(note, answers, declined)), known_rules)
    if learned is None:
        return None
    if not learned:  # "nothing new", not "forget it all": the owner clears Learned by hand if they want to
        return note, check_ins
    return set_section(note, "Learned", "\n".join(f"- {line}" for line in learned)), check_ins


def save(path: Path, note: str) -> None:
    """Write the note via a temp file, so a crash mid-write can't cut off the owner's words."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(note)
    os.replace(tmp, path)
