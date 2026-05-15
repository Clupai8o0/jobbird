"""GradConnection / Prosple source.

Scrapes the two IT/Victoria search pages (graduate jobs and internships).
Uses Playwright because the listings page is client-rendered.

GradConnection (gradconnection.com.au) and Prosple (au.prosple.com) are the
same platform. We scrape GradConnection because the URL scheme is more stable.
"""

from __future__ import annotations

import asyncio
import re
from datetime import date
from urllib.parse import urljoin

import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.models import JobPosting, SourceName, SourceResult, VisaStatus
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

BASE = "https://www.gradconnection.com.au"

# Grad and intern pages for IT/Victoria
PAGES = [
    f"{BASE}/graduate-jobs/information-technology/victoria/",
    f"{BASE}/internships/information-technology/victoria/",
]

# Closing-date text: "Closes 30 Jun 2026", "Applications close 2026-06-30"
_CLOSES_PAT = re.compile(
    r"clos(?:e|es|ing|ed)\s+(?:on\s+)?(\d{1,2}\s+\w{3}\s+\d{4}|\d{4}-\d{2}-\d{2})",
    re.I,
)

_MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}


def _parse_closes(text: str) -> date | None:
    m = _CLOSES_PAT.search(text)
    if not m:
        return None
    raw = m.group(1).strip()
    try:
        return date.fromisoformat(raw)
    except ValueError:
        pass
    parts = raw.split()
    if len(parts) == 3:
        try:
            day = int(parts[0])
            mon = _MONTHS.get(parts[1][:3].lower(), 0)
            yr = int(parts[2])
            if mon:
                return date(yr, mon, day)
        except (ValueError, IndexError):
            pass
    return None


def _parse_cards(html: str) -> list[JobPosting]:
    tree = HTMLParser(html)
    out: list[JobPosting] = []
    seen: set[str] = set()

    # GradConnection renders job cards in several possible containers.
    card_selectors = [
        "div.listing-result",
        "article.job-listing",
        "div[class*='JobCard']",
        "div[class*='job-card']",
        "li[class*='job']",
        "div.result-item",
    ]
    cards = []
    for sel in card_selectors:
        cards = tree.css(sel)
        if cards:
            break

    if not cards:
        # Broad fallback: any anchor pointing to a job detail URL
        cards = tree.css("a[href*='/graduate-jobs/'], a[href*='/internships/']")

    for card in cards:
        # Title
        title_el = card.css_first(
            "h2 a, h3 a, h2, h3, [class*='title'] a, [class*='title'], a[href*='/graduate-jobs/'], a[href*='/internships/']"
        )
        title = title_el.text(strip=True) if title_el else ""
        if not title:
            if card.tag == "a":
                title = card.text(strip=True)
            if not title:
                continue

        # Link
        href = ""
        if card.tag == "a":
            href = card.attributes.get("href", "")
        if not href and title_el:
            href = title_el.attributes.get("href", "") if title_el.tag == "a" else ""
        if not href:
            link = card.css_first("a")
            href = link.attributes.get("href", "") if link else ""
        if not href:
            continue
        url = urljoin(BASE, href)

        # Company
        company_el = card.css_first(
            "[class*='company'], [class*='employer'], [class*='organisation'], span.name, p.name"
        )
        company = company_el.text(strip=True) if company_el else ""
        if not company:
            company = "GradConnection listing"

        # Location
        loc_el = card.css_first("[class*='location'], [class*='city']")
        location = loc_el.text(strip=True) if loc_el else "Melbourne VIC"

        # Posted / closes date (use closes date as proxy)
        card_text = card.text()
        closes = _parse_closes(card_text)
        posted_date: date | None = None
        if closes:
            # No posted_date on GradConnection; approximate from closing date
            posted_date = None  # leave unknown — ranker uses this for recency

        key = f"{company.lower()}|{title.lower()}"
        if key in seen:
            continue
        seen.add(key)

        try:
            out.append(
                JobPosting(
                    title=title,
                    company=company,
                    location=location,
                    snippet="",
                    posted_date=posted_date,
                    url=url,
                    source=SourceName.gradconnection,
                    visa=VisaStatus.unclear,
                )
            )
        except Exception as exc:
            log.debug("gradconnection.card_skip", reason=str(exc))

    return out


@register
class GradConnectionSource(Source):
    name = SourceName.gradconnection

    def __init__(self, pages: list[str] | None = None) -> None:
        self._pages = pages or PAGES

    async def fetch(self) -> SourceResult:
        jobs: list[JobPosting] = []
        errors: list[str] = []
        seen: set[str] = set()

        for url in self._pages:
            try:
                async with playwright_page() as page:
                    await polite_delay()
                    await page.goto(url, wait_until="domcontentloaded")
                    try:
                        await page.wait_for_load_state("networkidle", timeout=15_000)
                    except Exception:
                        pass
                    await page.evaluate("window.scrollBy(0, document.body.scrollHeight / 2)")
                    await asyncio.sleep(1.5)
                    html = await page.content()
            except Exception as exc:
                errors.append(f"{url}: {type(exc).__name__}: {exc}")
                continue

            for job in _parse_cards(html):
                if job.dedup_key() not in seen:
                    seen.add(job.dedup_key())
                    jobs.append(job)

        log.info("gradconnection.fetched", jobs=len(jobs))
        return SourceResult(
            name=self.name,
            ok=bool(jobs) or not errors,
            error="; ".join(errors) if errors else None,
            jobs=jobs,
        )
