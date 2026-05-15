from __future__ import annotations

import re
from datetime import date
from pathlib import Path

import yaml

from jobbird.config import Settings, get_settings
from jobbird.models import Brief, Event, Hackathon, JobPosting, VisaStatus


VISA_LABELS = {
    VisaStatus.accepts_485: "accepts 485",
    VisaStatus.international_supported: "international support stated",
    VisaStatus.citizen_pr_required: "citizen/PR required",
    VisaStatus.unclear: "unclear",
}


def _render_frontmatter(brief: Brief) -> str:
    fm: dict = {
        "type": "job-brief",
        "date": brief.target_date.isoformat(),
        "generated_at": brief.generated_at.isoformat(),
        "sources_run": [s.value for s in brief.sources_run],
        "sources_failed": [s.value for s in brief.sources_failed],
        "roles_found": brief.roles_before_filter,
        "roles_after_filter": brief.roles_after_filter,
        "runtime_seconds": round(brief.runtime_seconds, 2),
    }
    body = yaml.safe_dump(fm, sort_keys=False, default_flow_style=False).strip()
    return f"---\n{body}\n---\n"


def _render_role(role: JobPosting) -> str:
    posted = role.posted_date.isoformat() if role.posted_date else "unknown"
    visa = VISA_LABELS[role.visa]
    why = role.why_this_one or "—"
    lines = [
        f"### {role.company} — {role.title}  [score: {role.score}]\n",
        f"- **Posted:** {posted}\n",
        f"- **Location:** {role.location}\n",
        f"- **Visa:** {visa}\n",
    ]
    if role.salary_label:
        lines.append(f"- **Salary:** {role.salary_label}\n")
    lines += [
        f"- **Why this one:** {why}\n",
        f"- **Source:** {role.source.value}\n",
        f"- **Link:** {role.url}\n",
    ]
    return "".join(lines)


def _render_event(ev: Event) -> str:
    when = ev.start.strftime("%a %d %b, %H:%M")
    return f"- **{ev.title}** — {ev.organizer} ({when}) — {ev.url}"


def _render_hackathon(h: Hackathon) -> str:
    when = h.start.isoformat() + (f" → {h.end.isoformat()}" if h.end else "")
    return f"- **{h.title}** — {h.organizer} ({when}) — {h.url}"


def render_brief_markdown(brief: Brief) -> str:
    out: list[str] = [_render_frontmatter(brief)]
    out.append(f"\n# Job Brief — {brief.weekday_str}\n")

    out.append("\n## Today's one action\n")
    out.append((brief.today_action or "—") + "\n")

    out.append(f"\n## Top roles ({len(brief.top_roles)})\n")
    if brief.top_roles:
        for role in brief.top_roles:
            out.append("\n" + _render_role(role))
    else:
        out.append("\nNo roles passed the filter today.\n")

    out.append("\n## Events (next 14 days)\n")
    if brief.events:
        for ev in brief.events:
            out.append(_render_event(ev) + "\n")
    else:
        out.append("None worth surfacing this week.\n")

    out.append("\n## Hackathons (next 60 days)\n")
    if brief.hackathons:
        for h in brief.hackathons:
            out.append(_render_hackathon(h) + "\n")
    else:
        out.append("None worth surfacing.\n")

    out.append("\n## Manual LinkedIn search\n")
    out.append((brief.linkedin_search or "—") + "\n")

    out.append("\n## Run diagnostics\n")
    failed = ", ".join(s.value for s in brief.sources_failed) or "none"
    out.append(f"- Sources that failed: {failed}\n")
    out.append(f"- Runtime: {round(brief.runtime_seconds, 2)}s\n")
    out.append(f"- Roles before filter: {brief.roles_before_filter}\n")
    out.append(f"- Roles after filter: {brief.roles_after_filter}\n")

    return "".join(out)


def brief_path(target_date: date, settings: Settings | None = None) -> Path:
    s = settings or get_settings()
    return s.daily_dir / f"{target_date.isoformat()}-job-brief.md"


def daily_note_path(target_date: date, settings: Settings | None = None) -> Path:
    s = settings or get_settings()
    return s.daily_dir / f"{target_date.isoformat()}.md"


def _truncate(text: str, limit: int = 80) -> str:
    text = text.strip().replace("\n", " ")
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


DAILY_NOTE_MARKER = re.compile(r"^- \[\[\d{4}-\d{2}-\d{2}-job-brief\|", re.MULTILINE)


def _upsert_daily_note_line(existing: str, new_line: str) -> str:
    if DAILY_NOTE_MARKER.search(existing):
        return DAILY_NOTE_MARKER.sub(new_line.split("|")[0] + "|", existing, count=1)
    sep = "" if existing.endswith("\n") or not existing else "\n"
    return existing + sep + new_line + "\n"


def write_brief(brief: Brief, *, settings: Settings | None = None) -> Path:
    """Write the brief to the vault and update today's daily note.

    Idempotent — running twice on the same day overwrites the brief and
    rewrites the daily-note pointer line in place.
    """
    s = settings or get_settings()
    s.daily_dir.mkdir(parents=True, exist_ok=True)

    path = brief_path(brief.target_date, s)
    path.write_text(render_brief_markdown(brief))

    note_path = daily_note_path(brief.target_date, s)
    short = _truncate(brief.today_action or "no action picked", 80)
    pointer = f"- [[{brief.target_date.isoformat()}-job-brief|🎯 Job brief]] — {short}"

    if note_path.exists():
        updated = _upsert_daily_note_line(note_path.read_text(), pointer)
    else:
        updated = pointer + "\n"
    note_path.write_text(updated)

    return path
