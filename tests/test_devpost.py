"""Devpost row-mapping + date-range parser tests."""

from __future__ import annotations

from datetime import date

from jobbird.models import SourceName
from jobbird.sources.devpost import _hackathon_from_row, _parse_dates


def test_parses_same_month_range():
    start, end = _parse_dates("Aug 12 - 14, 2026")
    assert start == date(2026, 8, 12)
    assert end == date(2026, 8, 14)


def test_parses_cross_month_range():
    start, end = _parse_dates("Aug 26 - Sep 28, 2026")
    assert start == date(2026, 8, 26)
    assert end == date(2026, 9, 28)


def test_parser_returns_none_on_junk():
    start, end = _parse_dates("rolling submissions")
    assert start is None and end is None


def test_row_to_hackathon_happy_path():
    row = {
        "title": "AI Builders Hackathon",
        "url": "https://aibuilders.devpost.com",
        "submission_period_dates": "Jun 1 - Jul 15, 2026",
        "organization_name": "AI Builders",
        "displayed_location": {"location": "Online"},
    }
    hack = _hackathon_from_row(row)
    assert hack is not None
    assert hack.source == SourceName.devpost
    assert hack.start == date(2026, 6, 1)
    assert hack.end == date(2026, 7, 15)
    assert hack.organizer == "AI Builders"
    assert hack.location == "Online"


def test_row_missing_title_or_url_returns_none():
    assert _hackathon_from_row({"url": "https://x", "title": ""}) is None
    assert _hackathon_from_row({"title": "x", "url": ""}) is None


def test_row_with_unparseable_date_falls_back_to_today():
    row = {
        "title": "Open Hackathon",
        "url": "https://openhack.devpost.com",
        "submission_period_dates": "rolling submissions",
    }
    hack = _hackathon_from_row(row)
    assert hack is not None
    # The fallback is today() — we only check it's a real date, not the value.
    assert hack.start is not None
