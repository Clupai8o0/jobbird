"""LinkedIn jobs scraper — cookie-gated, default-off.

LinkedIn's ToS prohibits scraping and they actively counter it. This source
exists because the user explicitly opted in (overriding the original project
"no LinkedIn scraping" rule), and it is built to minimize risk:

* Default-off in :func:`jobbird.runtime_config._default_sources_enabled`.
* Requires a Keychain-stored ``li_at`` cookie (same pattern as DeakinTalent).
* Single Playwright session with a long polite delay; no parallel requests.
* Caps total queries hit per run.
* Surfaces session expiry as a soft error, never raises.

Set the cookie via ``scripts/refresh_linkedin_cookie.py``.
"""

from __future__ import annotations

import asyncio
import json
import re
from datetime import date, timedelta
from urllib.parse import quote_plus, urljoin

import keyring
import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import JobPosting, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register

log = structlog.get_logger(__name__)

BASE = "https://www.linkedin.com"
MAX_QUERIES = 4

# LinkedIn's job search URL with geoId 101452733 = Melbourne, Victoria; f_TPR=r86400 = past 24h.
def _search_url(keyword: str, *, days: int = 1) -> str:
    seconds = max(days, 1) * 86400
    return (
        f"{BASE}/jobs/search/?keywords={quote_plus(keyword)}"
        f"&location=Melbourne%2C%20Victoria%2C%20Australia"
        f"&geoId=101452733&f_TPR=r{seconds}"
    )


LOGIN_MARKERS = ("authwall", "checkpoint/lg/login", "uas/login", "join now")


def _load_cookies() -> dict[str, str] | None:
    s = get_settings()
    li_at = keyring.get_password(s.keychain_service, s.linkedin_li_at_key)
    if not li_at:
        return None
    cookies = {"li_at": li_at}
    jsess = keyring.get_password(s.keychain_service, s.linkedin_jsessionid_key)
    if jsess:
        # LinkedIn ships JSESSIONID with surrounding double quotes; preserve as stored.
        cookies["JSESSIONID"] = jsess
    return cookies


def _build_cookie_jar(cookies: dict[str, str]) -> list[dict]:
    jar: list[dict] = []
    for name, value in cookies.items():
        jar.append(
            {
                "name": name,
                "value": value,
                "domain": ".linkedin.com",
                "path": "/",
                "httpOnly": True,
                "secure": True,
            }
        )
    return jar


POSTED_DAYS = re.compile(r"(\d+)\s*day", re.I)
POSTED_HOURS = re.compile(r"(\d+)\s*hour", re.I)


def _parse_posted(text: str, *, today: date | None = None) -> date | None:
    today = today or date.today()
    s = text.lower()
    if "just now" in s or "moment" in s or POSTED_HOURS.search(s):
        return today
    m = POSTED_DAYS.search(s)
    if m:
        return today - timedelta(days=int(m.group(1)))
    return None


def _looks_logged_out(html: str, final_url: str) -> bool:
    lower_url = final_url.lower()
    if any(m in lower_url for m in LOGIN_MARKERS):
        return True
    lower = html.lower()
    return "<title>sign up | linkedin</title>" in lower or "join now to see" in lower


def _parse_cards(html: str) -> list[JobPosting]:
    """Parse the rendered ``/jobs/search`` results page.

    LinkedIn renders cards as ``<div class="job-card-container ...">`` or
    ``<li class="jobs-search-results__list-item">`` depending on locale and
    layout experiment; both are handled.
    """
    tree = HTMLParser(html)
    out: list[JobPosting] = []
    seen: set[str] = set()
    selectors = (
        "div.job-card-container",
        "li.jobs-search-results__list-item",
        "div.base-card",
        "div.base-search-card",
    )
    cards = []
    for sel in selectors:
        cards = tree.css(sel)
        if cards:
            break
    for card in cards:
        title_el = (
            card.css_first("a.job-card-list__title")
            or card.css_first("a.base-card__full-link")
            or card.css_first("h3.base-search-card__title")
        )
        title = title_el.text(strip=True) if title_el else ""
        link_el = (
            card.css_first("a.job-card-list__title")
            or card.css_first("a.base-card__full-link")
            or card.css_first("a")
        )
        href = link_el.attributes.get("href", "") if link_el else ""
        if not (title and href):
            continue
        url = urljoin(BASE, href.split("?")[0])
        company_el = (
            card.css_first("h4.base-search-card__subtitle")
            or card.css_first(".job-card-container__primary-description")
            or card.css_first("a.hidden-nested-link")
        )
        company = company_el.text(strip=True) if company_el else ""
        if not company:
            continue
        loc_el = (
            card.css_first(".job-search-card__location")
            or card.css_first(".job-card-container__metadata-item")
        )
        location = loc_el.text(strip=True) if loc_el else "Melbourne VIC"
        time_el = card.css_first("time")
        posted_text = (
            time_el.attributes.get("datetime", "") if time_el else ""
        ) or (time_el.text(strip=True) if time_el else "")
        posted = _parse_posted(posted_text)
        snippet_el = card.css_first(".job-card-container__metadata, .job-search-card__snippet")
        snippet = snippet_el.text(strip=True) if snippet_el else ""
        try:
            job = JobPosting(
                title=title,
                company=company,
                location=location,
                snippet=snippet,
                posted_date=posted,
                url=url,
                source=SourceName.linkedin,
            )
        except Exception as exc:
            log.debug("linkedin.card_skip", reason=str(exc))
            continue
        if job.dedup_key() in seen:
            continue
        seen.add(job.dedup_key())
        out.append(job)
    return out


async def _fetch_one(url: str, cookies: dict[str, str]) -> tuple[str, str]:
    async with playwright_page(extra_cookies=_build_cookie_jar(cookies)) as page:
        await polite_delay()
        response = await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=12_000)
        except Exception:
            pass
        await page.evaluate("window.scrollBy(0, document.body.scrollHeight / 2)")
        await asyncio.sleep(1.5)
        html = await page.content()
        final_url = response.url if response else url
        return html, final_url


@register
class LinkedInSource(Source):
    name = SourceName.linkedin

    # Same defaults as Seek — keeps `RoleTargets.job_titles` in sync when
    # the user customizes via the UI.
    DEFAULT_QUERIES = [
        "graduate software engineer",
        "software engineer intern",
        "junior software engineer",
    ]

    def __init__(self, queries: list[str] | None = None) -> None:
        # Cap to MAX_QUERIES to keep request volume below LinkedIn's tolerance window.
        self.queries = (queries or self.DEFAULT_QUERIES)[:MAX_QUERIES]

    async def fetch(self) -> SourceResult:
        cookies = _load_cookies()
        if not cookies:
            return SourceResult(
                name=self.name,
                ok=False,
                error=(
                    "No LinkedIn session cookie in Keychain. "
                    "Run `uv run python scripts/refresh_linkedin_cookie.py` to set it."
                ),
            )

        jobs: list[JobPosting] = []
        errors: list[str] = []
        seen: set[str] = set()

        for q in self.queries:
            url = _search_url(q)
            try:
                html, final_url = await _fetch_one(url, cookies)
            except Exception as exc:
                errors.append(f"{q}: {type(exc).__name__}: {exc}")
                continue
            if _looks_logged_out(html, final_url):
                return SourceResult(
                    name=self.name,
                    ok=False,
                    error=(
                        "LinkedIn session expired or rejected. "
                        "Refresh the cookie via scripts/refresh_linkedin_cookie.py."
                    ),
                    jobs=jobs,
                )
            for job in _parse_cards(html):
                if job.dedup_key() in seen:
                    continue
                seen.add(job.dedup_key())
                jobs.append(job)

        return SourceResult(
            name=self.name,
            ok=bool(jobs) or not errors,
            error="; ".join(errors) if errors else None,
            jobs=jobs,
        )


# Silence unused-import warnings for stdlib helpers retained for potential
# future JSON-extraction paths.
_ = json
