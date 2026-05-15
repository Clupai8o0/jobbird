from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from jobbird.sources.indeed import _looks_blocked, _parse_cards, _parse_posted, _parse_script_json


FIXTURE = Path(__file__).parent / "fixtures" / "indeed_sample.html"


def test_looks_blocked_short_response():
    assert _looks_blocked("oops")


def test_looks_blocked_captcha_marker():
    assert _looks_blocked("<html>" + ("x" * 600) + "verify you are human</html>")


def test_looks_blocked_normal_html_passes():
    assert not _looks_blocked("<html>" + ("x" * 4000) + "</html>")


def test_parse_posted_just_posted():
    today = date(2026, 5, 13)
    assert _parse_posted("Just posted", today=today) == today
    assert _parse_posted("Posted 2 days ago", today=today) == today - timedelta(days=2)
    assert _parse_posted("not a date", today=today) is None


def test_looks_blocked_extra_markers():
    assert _looks_blocked("<html>" + "y" * 600 + "just a moment...</html>")
    assert _looks_blocked("<html>" + "y" * 600 + "ddos-guard</html>")


def test_parse_cards_fixture():
    html = FIXTURE.read_text()
    jobs = _parse_cards(html)
    assert len(jobs) == 2
    titles = {j.title for j in jobs}
    assert "Graduate Software Engineer" in titles
    assert "Software Engineer Intern" in titles
    atlassian = next(j for j in jobs if j.company == "Atlassian")
    assert str(atlassian.url).endswith("/viewjob?jk=abc123")
    assert "Melbourne" in atlassian.location


def _make_mosaic_html(results: list[dict]) -> str:
    payload = {
        "metaData": {
            "mosaicProviderJobcardsModel": {"results": results}
        }
    }
    json_str = json.dumps(payload)
    return (
        f"<html><head></head><body>"
        f"<script>window.mosaic.providerData[\"mosaic-provider-jobcards\"] = {json_str};\n</script>"
        f"</body></html>"
    )


def test_parse_script_json_extracts_jobs():
    html = _make_mosaic_html([
        {
            "title": "Graduate Software Engineer",
            "company": "BigCorp",
            "formattedLocation": "Melbourne VIC",
            "jobkey": "abc999",
            "snippet": "Great role. Just posted.",
            "formattedRelativeTime": "Just posted",
        },
        {
            "title": "Software Engineer Intern",
            "company": "StartupX",
            "formattedLocation": "Melbourne VIC",
            "jobkey": "def888",
            "snippet": "Internship. Posted 1 day ago.",
            "formattedRelativeTime": "Posted 1 day ago",
        },
    ])
    jobs = _parse_script_json(html)
    assert len(jobs) == 2
    titles = {j.title for j in jobs}
    assert "Graduate Software Engineer" in titles
    assert "Software Engineer Intern" in titles


def test_parse_script_json_skips_incomplete_records():
    html = _make_mosaic_html([
        {"title": "No company here", "jobkey": "x1"},
        {"company": "Acme", "jobkey": "x2"},  # no title
        {"title": "Valid Role", "company": "Acme", "jobkey": "x3", "formattedLocation": "Melbourne VIC"},
    ])
    jobs = _parse_script_json(html)
    assert len(jobs) == 1
    assert jobs[0].title == "Valid Role"


def test_parse_script_json_deduplicates():
    result = {
        "title": "Dev",
        "company": "Acme",
        "formattedLocation": "Melbourne VIC",
        "jobkey": "dup1",
    }
    html = _make_mosaic_html([result, result])
    jobs = _parse_script_json(html)
    assert len(jobs) == 1


def test_parse_script_json_no_data_returns_empty():
    html = "<html><body><p>Nothing here</p></body></html>"
    assert _parse_script_json(html) == []
