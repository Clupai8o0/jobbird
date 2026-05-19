"""The brief-building pipeline: fetch → collect → filter → rank → annotate.

This is the orchestration core, kept free of I/O concerns (CLI args, printing,
vault writes) so both the CLI (:mod:`jobbird.__main__`) and the FastAPI server
can drive it the same way. Persistence lives in :mod:`jobbird.store` and
:mod:`jobbird.writer`.
"""

from __future__ import annotations

import asyncio
import time
from datetime import date, datetime, timedelta, timezone

import structlog

from jobbird import claude_summary
from jobbird.config import get_settings
from jobbird.filter import filter_roles, parse_applications_log
from jobbird.models import (
    Brief,
    Event,
    Hackathon,
    JobPosting,
    SourceName,
    SourceResult,
    StudentAvailability,
)
from jobbird.ranker import parse_target_employers, rank
from jobbird.runtime_config import RoleTargets, RuntimeConfig
from jobbird.sources import create_sources
from jobbird.sources.base import Source

log = structlog.get_logger(__name__)

EVENT_HORIZON_DAYS = 14
HACKATHON_HORIZON_DAYS = 60
TOP_ROLES = 5  # fallback; overridden by RuntimeConfig.top_roles_count at runtime


# ── Source selection ───────────────────────────────────────────────────────────

def _job_queries_for(targets: RoleTargets, availability: StudentAvailability) -> list[str]:
    """Job-board search queries, deduped, with internship queries layered in
    when the user is on break or graduated (i.e. full-time work is in-bounds).
    """
    out: list[str] = []
    seen: set[str] = set()
    for q in targets.job_titles:
        if q.lower() not in seen:
            seen.add(q.lower())
            out.append(q)
    if availability in (StudentAvailability.on_break, StudentAvailability.graduated):
        for q in targets.internship_titles:
            if q.lower() not in seen:
                seen.add(q.lower())
                out.append(q)
    return out


def _gradconnection_pages(availability: StudentAvailability) -> list[str]:
    """Pages to crawl on GradConnection.

    During study we focus on the grad-jobs page; during a break we also pull
    the internships page so summer/winter programs surface.
    """
    base = "https://www.gradconnection.com.au"
    pages = [f"{base}/graduate-jobs/information-technology/victoria/"]
    if availability != StudentAvailability.graduated:
        pages.append(f"{base}/internships/information-technology/victoria/")
    return pages


def _source_kwargs(config: RuntimeConfig) -> dict[SourceName, dict[str, object]]:
    """Per-source kwargs derived from the runtime config.

    Adding a new knob to a source is a two-line change here plus a kwarg on
    the source's ``__init__``; the registry drops anything unknown so callers
    can be generous.
    """
    targets = config.role_targets
    job_queries = _job_queries_for(targets, config.student_availability)
    event_keywords = list(targets.event_keywords)
    hack_keywords = list(targets.hackathon_keywords)
    include_remote = targets.include_remote_hackathons

    return {
        SourceName.indeed: {"queries": job_queries},
        SourceName.seek: {"queries": [q.replace(" ", "-") for q in job_queries]},
        SourceName.linkedin: {"queries": job_queries},
        SourceName.deakin_talent: {"options": config.source_options.deakin_talent},
        SourceName.gradconnection: {
            "pages": _gradconnection_pages(config.student_availability)
        },
        SourceName.eventbrite: {
            "event_queries": event_keywords,
            "hackathon_queries": hack_keywords,
            "include_remote_hackathons": include_remote,
        },
        SourceName.meetup: {"queries": event_keywords},
        SourceName.luma: {
            "hackathon_keywords": hack_keywords,
            "include_remote": include_remote,
        },
        SourceName.devpost: {"online_only": include_remote},
    }


def select_sources(
    config: RuntimeConfig,
    *,
    subset: list[SourceName] | None = None,
) -> list[Source]:
    """Build the Source instances for this run.

    ``subset`` is an explicit CLI override (run exactly these). Without it, the
    enabled-source toggles from the runtime config decide.

    Each source is instantiated with config-derived kwargs (queries from
    ``RoleTargets``, internship queries gated by ``student_availability``,
    hackathon keywords & remote flag for event sources) — so flipping a value
    in :class:`RuntimeConfig` actually changes what the next run pulls.
    """
    names = subset if subset is not None else [
        SourceName(n) for n in config.enabled_source_names()
    ]
    return create_sources(names, kwargs_by_name=_source_kwargs(config))


# ── Collection helpers ─────────────────────────────────────────────────────────

async def _run_sources(sources: list[Source]) -> list[SourceResult]:
    return await asyncio.gather(*(s.safe_fetch() for s in sources))


def _collect(
    results: list[SourceResult],
) -> tuple[list[JobPosting], list[Event], list[Hackathon]]:
    jobs: list[JobPosting] = []
    events: list[Event] = []
    hacks: list[Hackathon] = []
    for r in results:
        jobs.extend(r.jobs)
        events.extend(r.events)
        hacks.extend(r.hackathons)
    return jobs, events, hacks


def _events_within(events: list[Event], days: int) -> list[Event]:
    horizon = datetime.now(timezone.utc) + timedelta(days=days)
    upcoming: list[Event] = []
    for e in events:
        start = e.start if e.start.tzinfo else e.start.replace(tzinfo=timezone.utc)
        if start <= horizon:
            upcoming.append(e)
    return sorted(upcoming, key=lambda e: e.start)[:10]


def _hackathons_within(hacks: list[Hackathon], days: int) -> list[Hackathon]:
    horizon = date.today() + timedelta(days=days)
    return sorted([h for h in hacks if h.start <= horizon], key=lambda h: h.start)[:5]


# ── Pipeline ───────────────────────────────────────────────────────────────────

async def build_brief(
    target_date: date,
    *,
    config: RuntimeConfig | None = None,
    source_subset: list[SourceName] | None = None,
) -> Brief:
    """Run every selected source and assemble a :class:`Brief`.

    Pure orchestration — does not write to disk. The caller persists the result
    via :mod:`jobbird.store` / :mod:`jobbird.writer`.
    """
    config = config or RuntimeConfig.load()
    settings = get_settings()
    started = time.monotonic()

    sources = select_sources(config, subset=source_subset)
    log.info(
        "pipeline.start",
        sources=[s.name.value for s in sources],
        date=target_date.isoformat(),
    )

    results = await _run_sources(sources)
    failed = [r.name for r in results if not r.ok]
    for r in results:
        if not r.ok:
            log.warning("source.failed_final", source=r.name.value, error=r.error)
        elif r.error:
            log.info("source.partial_errors", source=r.name.value, error=r.error)

    raw_jobs, raw_events, raw_hacks = _collect(results)
    log.info(
        "pipeline.collected",
        jobs=len(raw_jobs),
        events=len(raw_events),
        hackathons=len(raw_hacks),
    )

    applied = parse_applications_log(settings.applications_path)
    filtered_jobs = filter_roles(
        raw_jobs,
        already_applied=applied,
        rules=config.filter_rules,
        allow_unpaid_internships=config.role_targets.allow_unpaid_internships,
    )
    log.info("pipeline.filtered", before=len(raw_jobs), after=len(filtered_jobs))

    targets = parse_target_employers(settings.employers_target_path)
    top_roles = rank(
        filtered_jobs,
        target_employers=targets,
        today=target_date,
        top_n=config.top_roles_count,
        weights=config.scoring_weights,
        availability=config.student_availability,
    )
    # rank() sorts in place, so filtered_jobs is now the full ranked list.
    all_roles = list(filtered_jobs)

    # Claude calls — no-ops when ANTHROPIC_API_KEY is unset.
    claude_summary.annotate_roles(top_roles)
    today_action = claude_summary.write_today_action(top_roles, raw_events, raw_hacks)
    linkedin = claude_summary.build_linkedin_search(list(targets))

    return Brief(
        generated_at=datetime.now(timezone.utc),
        target_date=target_date,
        sources_run=[s.name for s in sources],
        sources_failed=failed,
        roles_before_filter=len(raw_jobs),
        roles_after_filter=len(filtered_jobs),
        runtime_seconds=time.monotonic() - started,
        top_roles=top_roles,
        all_roles=all_roles,
        events=_events_within(raw_events, EVENT_HORIZON_DAYS),
        hackathons=_hackathons_within(raw_hacks, HACKATHON_HORIZON_DAYS),
        today_action=today_action,
        linkedin_search=linkedin,
    )
