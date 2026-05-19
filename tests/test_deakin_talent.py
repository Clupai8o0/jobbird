from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import patch

from jobbird.models import SourceName
from jobbird.runtime_config import DeakinTalentOptions
from jobbird.sources.deakin_talent import (
    BASE,
    DeakinTalentSource,
    JOBS_PATH,
    _enabled_categories,
)


def _card_html(*titles_companies: tuple[str, str]) -> str:
    cards = "".join(
        f"""
        <a class="card-job" href="/leap/job-{i}.html">
          <div class="card-job-details">
            <h2>{title}</h2>
            <p class="card-job-org">{company}</p>
            <p class="card-job-spec">Full-time | Melbourne VIC | SWE</p>
          </div>
        </a>
        """
        for i, (title, company) in enumerate(titles_companies)
    )
    return f"<html><body>{cards}</body></html>"


def test_enabled_categories_obeys_toggles():
    opts = DeakinTalentOptions(
        scrape_jobs=True,
        scrape_internships=False,
        scrape_student_jobs=True,
        jobs_query="",
        student_jobs_query="?type=student",
    )
    rows = _enabled_categories(opts)
    assert [label for label, _ in rows] == ["jobs", "student_jobs"]
    assert [q for _, q in rows] == ["", "?type=student"]


def test_fetch_hits_each_enabled_category_and_dedupes():
    # Two categories share one duplicate role (same company+title) → it should
    # appear exactly once in the merged result.
    calls: list[str] = []

    async def fake_fetch(cookie: str, query: str) -> tuple[str, str]:  # noqa: ARG001
        calls.append(query)
        if query == "":
            html = _card_html(("Grad Engineer", "Canva"), ("Duplicate Role", "Atlassian"))
        elif query == "?type=internship":
            html = _card_html(
                ("SWE Intern", "Atlassian"),
                ("Duplicate Role", "Atlassian"),  # same company+title as Jobs feed
            )
        else:
            html = _card_html()
        return html, f"{BASE}{JOBS_PATH}{query}"

    options = DeakinTalentOptions(
        scrape_jobs=True,
        scrape_internships=True,
        scrape_student_jobs=False,
        jobs_query="",
        internships_query="?type=internship",
    )
    src = DeakinTalentSource(options=options)
    with patch("jobbird.sources.deakin_talent._load_cookie", return_value="abc"), patch(
        "jobbird.sources.deakin_talent._fetch", side_effect=fake_fetch
    ):
        result = asyncio.run(src.fetch())

    assert result.ok is True
    assert result.name is SourceName.deakin_talent
    assert calls == ["", "?type=internship"]
    titles = sorted(j.title for j in result.jobs)
    assert titles == ["Duplicate Role", "Grad Engineer", "SWE Intern"]


def test_fetch_returns_empty_when_all_categories_disabled():
    options = DeakinTalentOptions(
        scrape_jobs=False, scrape_internships=False, scrape_student_jobs=False
    )
    src = DeakinTalentSource(options=options)
    with patch("jobbird.sources.deakin_talent._load_cookie", return_value="abc"):
        result = asyncio.run(src.fetch())
    assert result.ok is True
    assert result.jobs == []
    assert result.error and "disabled" in result.error.lower()


def test_fetch_surfaces_session_expired_once():
    # Even if jobs returns valid HTML first, an expired session on any later
    # category should short-circuit and surface the refresh instructions.
    async def fake_fetch(cookie: str, query: str) -> tuple[str, str]:  # noqa: ARG001
        if query == "":
            return _card_html(("Grad", "Canva")), f"{BASE}{JOBS_PATH}"
        return (
            "<html><body>Please log in to view</body></html>",
            "https://talent.deakin.edu.au/student/login",
        )

    options = DeakinTalentOptions(scrape_jobs=True, scrape_internships=True)
    src = DeakinTalentSource(options=options)
    with patch("jobbird.sources.deakin_talent._load_cookie", return_value="abc"), patch(
        "jobbird.sources.deakin_talent._fetch", side_effect=fake_fetch
    ):
        result = asyncio.run(src.fetch())
    assert result.ok is False
    assert result.error and "session expired" in result.error.lower()


def test_fetch_partial_failure_keeps_other_categories():
    # If one category raises, the other's results still come through and the
    # error is surfaced as a partial-error string (the SourceResult stays ok).
    async def fake_fetch(cookie: str, query: str) -> tuple[str, str]:  # noqa: ARG001
        if query == "":
            return _card_html(("Grad", "Canva")), f"{BASE}{JOBS_PATH}"
        raise RuntimeError("network blew up")

    options = DeakinTalentOptions(scrape_jobs=True, scrape_internships=True)
    src = DeakinTalentSource(options=options)
    with patch("jobbird.sources.deakin_talent._load_cookie", return_value="abc"), patch(
        "jobbird.sources.deakin_talent._fetch", side_effect=fake_fetch
    ):
        result = asyncio.run(src.fetch())
    assert result.ok is True
    assert [j.title for j in result.jobs] == ["Grad"]
    assert result.error and "internships" in result.error


def test_pipeline_passes_deakin_options_via_kwargs():
    # Smoke test: the pipeline's per-source kwarg map carries the configured
    # options through to the registry's constructor.
    from jobbird.pipeline import _source_kwargs
    from jobbird.runtime_config import RuntimeConfig
    from jobbird.sources.registry import create_source

    config = RuntimeConfig()
    config.source_options.deakin_talent.scrape_internships = False
    kwargs_map: dict[SourceName, dict[str, Any]] = _source_kwargs(config)  # type: ignore[assignment]
    source = create_source(SourceName.deakin_talent, **kwargs_map[SourceName.deakin_talent])
    assert isinstance(source, DeakinTalentSource)
    assert source.options.scrape_internships is False
    assert source.options.scrape_jobs is True
