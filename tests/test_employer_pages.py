from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from jobbird.sources.employer_pages import (
    _is_tech_title,
    _is_skip_title,
    _parse_cards,
)


# ── Tech title filter ──────────────────────────────────────────────────────────

def test_is_tech_title_accepts_engineering():
    assert _is_tech_title("Graduate Software Engineer")
    assert _is_tech_title("Backend Developer")
    assert _is_tech_title("Data Scientist")
    assert _is_tech_title("Machine Learning Intern")
    assert _is_tech_title("Junior QA Analyst")


def test_is_tech_title_rejects_non_tech():
    assert not _is_tech_title("Office Manager")
    assert not _is_tech_title("Content Writer")
    assert not _is_tech_title("Marketing Coordinator")


def test_is_skip_title_blocks_recruiter():
    assert _is_skip_title("Technical Recruiter")
    assert _is_skip_title("Talent Acquisition Partner")
    assert _is_skip_title("Recruiting Coordinator")


def test_is_skip_title_passes_engineer():
    assert not _is_skip_title("Software Engineer")
    assert not _is_skip_title("Graduate Developer")


# ── HTML card parser (playwright/httpx engine) ─────────────────────────────────

_SIMPLE_HTML = """
<html><body>
<div class="job-card">
  <h3><a href="/careers/123">Graduate Software Engineer</a></h3>
  <span class="location">Melbourne VIC</span>
</div>
<div class="job-card">
  <h3><a href="/careers/456">Backend Developer</a></h3>
  <span class="location">Remote, Australia</span>
</div>
</body></html>
"""

_ENTRY = {
    "name": "TestCo",
    "card_selector": "div.job-card",
    "title_selector": "h3 a",
    "link_selector": "a",
    "location_selector": ".location",
}


def test_parse_cards_extracts_jobs():
    jobs = _parse_cards(_SIMPLE_HTML, _ENTRY, "https://testco.com")
    assert len(jobs) == 2
    titles = {j.title for j in jobs}
    assert "Graduate Software Engineer" in titles
    assert "Backend Developer" in titles


def test_parse_cards_resolves_relative_urls():
    jobs = _parse_cards(_SIMPLE_HTML, _ENTRY, "https://testco.com")
    urls = {str(j.url) for j in jobs}
    assert "https://testco.com/careers/123" in urls


def test_parse_cards_uses_location():
    jobs = _parse_cards(_SIMPLE_HTML, _ENTRY, "https://testco.com")
    locations = {j.location for j in jobs}
    assert "Melbourne VIC" in locations
    assert "Remote, Australia" in locations


def test_parse_cards_no_cards_returns_empty():
    jobs = _parse_cards("<html><body><p>No jobs</p></body></html>", _ENTRY, "https://x.com")
    assert jobs == []


# ── Greenhouse API response parsing ───────────────────────────────────────────

_GREENHOUSE_RESPONSE = {
    "jobs": [
        {
            "id": 1,
            "title": "Software Engineer",
            "absolute_url": "https://boards.greenhouse.io/testco/jobs/1",
            "location": {"name": "Melbourne, Australia"},
            "offices": [{"name": "Melbourne"}],
            "departments": [{"name": "Engineering"}],
            "content": "<p>We are looking for a software engineer...</p>",
        },
        {
            "id": 2,
            "title": "Graduate Data Scientist",
            "absolute_url": "https://boards.greenhouse.io/testco/jobs/2",
            "location": {"name": "Sydney, Australia"},
            "offices": [{"name": "Sydney"}],
            "departments": [{"name": "Data"}],
            "content": "<p>Data science role in Sydney.</p>",
        },
        {
            "id": 3,
            "title": "Marketing Manager",
            "absolute_url": "https://boards.greenhouse.io/testco/jobs/3",
            "location": {"name": "Melbourne, Australia"},
            "offices": [{"name": "Melbourne"}],
            "departments": [{"name": "Marketing"}],
            "content": "<p>Marketing role.</p>",
        },
        {
            "id": 4,
            "title": "Technical Recruiter",
            "absolute_url": "https://boards.greenhouse.io/testco/jobs/4",
            "location": {"name": "Melbourne, Australia"},
            "offices": [{"name": "Melbourne"}],
            "departments": [{"name": "HR"}],
            "content": "<p>Recruiting role.</p>",
        },
    ]
}


@pytest.mark.asyncio
async def test_greenhouse_fetch_filters_by_location():
    entry = {
        "name": "TestCo",
        "greenhouse_slug": "testco",
        "location_filter": ["melbourne"],
    }
    mock_resp = MagicMock()
    mock_resp.json.return_value = _GREENHOUSE_RESPONSE
    mock_resp.raise_for_status = MagicMock()

    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_cm = MagicMock()
    mock_cm.__aenter__ = AsyncMock(return_value=mock_client)
    mock_cm.__aexit__ = AsyncMock(return_value=False)

    with patch("jobbird.sources.employer_pages.httpx.AsyncClient", return_value=mock_cm):
        with patch("jobbird.sources.employer_pages.polite_delay", new_callable=AsyncMock):
            from jobbird.sources.employer_pages import _fetch_greenhouse
            jobs = await _fetch_greenhouse(entry)

    # Only Melbourne + tech titles — Sydney job and Marketing/Recruiter filtered out
    assert all("Melbourne" in j.location or "Australia" in j.location for j in jobs)
    titles = {j.title for j in jobs}
    assert "Software Engineer" in titles
    assert "Graduate Data Scientist" not in titles  # Sydney
    assert "Marketing Manager" not in titles        # non-tech
    assert "Technical Recruiter" not in titles      # skip title


@pytest.mark.asyncio
async def test_greenhouse_fetch_strips_html_from_content():
    entry = {
        "name": "TestCo",
        "greenhouse_slug": "testco",
        "location_filter": ["melbourne"],
    }
    mock_resp = MagicMock()
    mock_resp.json.return_value = {
        "jobs": [{
            "id": 1,
            "title": "Software Engineer",
            "absolute_url": "https://boards.greenhouse.io/testco/jobs/1",
            "location": {"name": "Melbourne, Australia"},
            "offices": [{"name": "Melbourne"}],
            "departments": [{"name": "Engineering"}],
            "content": "<p>We are looking for a <strong>software engineer</strong>.</p>",
        }]
    }
    mock_resp.raise_for_status = MagicMock()
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_cm = MagicMock()
    mock_cm.__aenter__ = AsyncMock(return_value=mock_client)
    mock_cm.__aexit__ = AsyncMock(return_value=False)

    with patch("jobbird.sources.employer_pages.httpx.AsyncClient", return_value=mock_cm):
        with patch("jobbird.sources.employer_pages.polite_delay", new_callable=AsyncMock):
            from jobbird.sources.employer_pages import _fetch_greenhouse
            jobs = await _fetch_greenhouse(entry)

    assert jobs[0].snippet == "We are looking for a software engineer."
