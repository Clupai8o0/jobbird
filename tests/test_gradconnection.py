from __future__ import annotations

from jobbird.sources.gradconnection import _parse_cards, _parse_closes
from datetime import date


# ── _parse_closes ──────────────────────────────────────────────────────────────

def test_parse_closes_iso():
    assert _parse_closes("Applications close 2026-06-30") == date(2026, 6, 30)


def test_parse_closes_human():
    assert _parse_closes("Closes 15 Jul 2026") == date(2026, 7, 15)


def test_parse_closes_none():
    assert _parse_closes("Applications open now") is None


# ── _parse_cards ───────────────────────────────────────────────────────────────

_SIMPLE_HTML = """
<html><body>
<div class="listing-result">
  <h2><a href="/graduate-jobs/canva/software-engineer/">Graduate Software Engineer</a></h2>
  <span class="company">Canva</span>
  <span class="location">Melbourne VIC</span>
  <p>Closes 30 Jun 2026</p>
</div>
<div class="listing-result">
  <h2><a href="/internships/atlassian/intern/">Software Engineer Intern</a></h2>
  <span class="company">Atlassian</span>
  <span class="location">Sydney NSW</span>
  <p>Closes 1 Jul 2026</p>
</div>
</body></html>
"""


def test_parse_cards_extracts_two_jobs():
    jobs = _parse_cards(_SIMPLE_HTML)
    assert len(jobs) == 2


def test_parse_cards_correct_title_and_company():
    jobs = _parse_cards(_SIMPLE_HTML)
    by_company = {j.company: j for j in jobs}
    assert "Canva" in by_company
    assert by_company["Canva"].title == "Graduate Software Engineer"
    assert by_company["Atlassian"].title == "Software Engineer Intern"


def test_parse_cards_url_resolved():
    jobs = _parse_cards(_SIMPLE_HTML)
    urls = {str(j.url) for j in jobs}
    assert any("canva" in u for u in urls)


def test_parse_cards_deduplicates():
    html = _SIMPLE_HTML + _SIMPLE_HTML  # duplicate the block
    jobs = _parse_cards(html)
    assert len(jobs) == 2


def test_parse_cards_anchor_fallback():
    """Falls back to bare anchor links when no card container found."""
    html = """
    <html><body>
    <a href="/graduate-jobs/seek/backend-engineer/">Backend Engineer at Seek</a>
    </body></html>
    """
    jobs = _parse_cards(html)
    assert len(jobs) == 1
    assert "Backend Engineer" in jobs[0].title
