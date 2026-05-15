from __future__ import annotations

import asyncio
import re
from datetime import date, timedelta
from urllib.parse import urljoin

import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.models import JobPosting, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

QUERIES = [
    "graduate-software-engineer",
    "software-engineer-intern",
    "junior-software-engineer",
]

BASE = "https://www.seek.com.au"


def _search_url(query_slug: str) -> str:
    return f"{BASE}/{query_slug}-jobs/in-All-Melbourne-VIC?daterange=1"


POSTED_DAYS = re.compile(r"(\d+)\s*d\s*ago", re.I)
POSTED_HOURS = re.compile(r"(\d+)\s*h\s*ago", re.I)


def _parse_posted(text: str, *, today: date | None = None) -> date | None:
    today = today or date.today()
    if POSTED_HOURS.search(text) or "today" in text.lower():
        return today
    m = POSTED_DAYS.search(text)
    if m:
        return today - timedelta(days=int(m.group(1)))
    return None


def _parse_cards(html: str) -> list[JobPosting]:
    tree = HTMLParser(html)
    out: list[JobPosting] = []
    seen: set[str] = set()
    cards = tree.css("article[data-card-type='JobCard'], article[data-automation='normalJob']")
    for card in cards:
        title_el = card.css_first("a[data-automation='jobTitle'], h3 a")
        title = title_el.text(strip=True) if title_el else ""
        href = title_el.attributes.get("href", "") if title_el else ""
        if not title or not href:
            continue
        url = urljoin(BASE + "/", href)
        company_el = card.css_first("[data-automation='jobCompany'], a[data-automation='jobCompany']")
        company = company_el.text(strip=True) if company_el else ""
        if not company:
            continue
        loc_el = card.css_first("[data-automation='jobLocation'], a[data-automation='jobLocation']")
        location = loc_el.text(strip=True) if loc_el else "Melbourne VIC"
        snippet_el = card.css_first("[data-automation='jobShortDescription'], span[data-automation='jobShortDescription']")
        snippet = snippet_el.text(strip=True) if snippet_el else ""
        posted = _parse_posted(card.text())

        try:
            job = JobPosting(
                title=title,
                company=company,
                location=location,
                snippet=snippet,
                posted_date=posted,
                url=url,
                source=SourceName.seek,
            )
        except Exception as exc:
            log.debug("seek.card_skip", reason=str(exc))
            continue
        if job.dedup_key() in seen:
            continue
        seen.add(job.dedup_key())
        out.append(job)
    return out


async def _fetch_seek(url: str) -> str:
    async with playwright_page() as page:
        await polite_delay()
        await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=15_000)
        except Exception:
            pass
        # One human-like scroll before extraction.
        await page.evaluate("window.scrollBy(0, document.body.scrollHeight / 2)")
        await asyncio.sleep(1.0)
        return await page.content()


@register
class SeekSource(Source):
    name = SourceName.seek

    def __init__(self, queries: list[str] | None = None) -> None:
        self.queries = queries or QUERIES

    async def fetch(self) -> SourceResult:
        all_jobs: list[JobPosting] = []
        errors: list[str] = []
        seen: set[str] = set()
        for q in self.queries:
            url = _search_url(q)
            try:
                html = await _fetch_seek(url)
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{q}: {type(exc).__name__}: {exc}")
                continue
            for job in _parse_cards(html):
                if job.dedup_key() in seen:
                    continue
                seen.add(job.dedup_key())
                all_jobs.append(job)
        return SourceResult(
            name=self.name,
            ok=bool(all_jobs),
            error="; ".join(errors) if errors else None,
            jobs=all_jobs,
        )
