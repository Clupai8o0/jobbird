from __future__ import annotations

import json
import re
from datetime import date, timedelta
from urllib.parse import quote_plus, urljoin

import httpx
import structlog
from selectolax.parser import HTMLParser

from jobbird import cookie_store
from jobbird.browser import pick_user_agent, playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import JobPosting, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

QUERIES = [
    "graduate software engineer",
    "software engineer intern",
    "junior software engineer",
]

BASE = "https://au.indeed.com"

ANTIBOT_MARKERS = (
    "verify you are human",
    "cf-chl",
    "checking your browser",
    "px-captcha",
    "enable javascript",
    "robot or human",
    "security check",
    "ddos-guard",
    "just a moment",
)


def _search_url(query: str) -> str:
    return f"{BASE}/jobs?q={quote_plus(query)}&l=Melbourne+VIC&fromage=1"


def _looks_blocked(html: str) -> bool:
    if len(html) < 500:
        return True
    low = html.lower()
    return any(m in low for m in ANTIBOT_MARKERS)


# Indeed's posted-date snippets: "Posted 2 days ago", "Just posted", "Today".
POSTED_DAYS = re.compile(r"posted\s+(\d+)\s+day", re.I)
POSTED_HOURS = re.compile(r"posted\s+\d+\+?\s+hour", re.I)


def _parse_posted(snippet: str, *, today: date | None = None) -> date | None:
    today = today or date.today()
    s = snippet.lower()
    if "just posted" in s or "today" in s or POSTED_HOURS.search(s):
        return today
    m = POSTED_DAYS.search(s)
    if m:
        return today - timedelta(days=int(m.group(1)))
    return None


# ── CSS-based parser (httpx fast-path and some Playwright renders) ─────────────

def _parse_cards(html: str) -> list[JobPosting]:
    tree = HTMLParser(html)
    cards = tree.css("a.tapItem, div.job_seen_beacon, a[data-jk]")
    out: list[JobPosting] = []
    seen_keys: set[str] = set()
    for card in cards:
        title_el = card.css_first("h2.jobTitle span[title], h2.jobTitle a, h2 span")
        title = (
            title_el.attributes.get("title")
            if title_el and title_el.attributes.get("title")
            else (title_el.text(strip=True) if title_el else "")
        )
        if not title:
            continue
        company_el = card.css_first("[data-testid='company-name'], span.companyName")
        company = company_el.text(strip=True) if company_el else ""
        if not company:
            continue
        loc_el = card.css_first("[data-testid='text-location'], div.companyLocation")
        location = loc_el.text(strip=True) if loc_el else "Melbourne VIC"
        snippet_el = card.css_first(".job-snippet, [data-testid='jobsnippet']")
        snippet = snippet_el.text(strip=True) if snippet_el else ""
        link_el = card.css_first("a[data-jk], h2.jobTitle a")
        href = ""
        if card.tag == "a" and card.attributes.get("href"):
            href = card.attributes["href"]
        elif link_el is not None:
            href = link_el.attributes.get("href", "") or ""
        if not href:
            jk = card.attributes.get("data-jk") if card.attributes else None
            if jk:
                href = f"/viewjob?jk={jk}"
        if not href:
            continue
        url = urljoin(BASE + "/", href)
        posted = _parse_posted(snippet) or _parse_posted(card.text())

        try:
            job = JobPosting(
                title=title,
                company=company,
                location=location,
                snippet=snippet,
                posted_date=posted,
                url=url,
                source=SourceName.indeed,
            )
        except Exception as exc:
            log.debug("indeed.card_skip", reason=str(exc))
            continue
        if job.dedup_key() in seen_keys:
            continue
        seen_keys.add(job.dedup_key())
        out.append(job)
    return out


# ── JSON extraction from Indeed's embedded mosaic/hydration data ───────────────

_MOSAIC_PAT = re.compile(
    r'window\.mosaic\.providerData\["mosaic-provider-jobcards"\]\s*=\s*(\{.*?\});\s*\n',
    re.DOTALL,
)
_HYDRATION_PAT = re.compile(
    r'"jobData"\s*:\s*(\{[^<]{20,}\})',
    re.DOTALL,
)


def _parse_script_json(html: str) -> list[JobPosting]:
    """Try to extract jobs from Indeed's embedded JS data blobs."""
    for pat in (_MOSAIC_PAT, _HYDRATION_PAT):
        m = pat.search(html)
        if not m:
            continue
        try:
            raw = json.loads(m.group(1))
        except json.JSONDecodeError:
            continue
        # navigate into known result paths
        results = (
            raw.get("metaData", {})
               .get("mosaicProviderJobcardsModel", {})
               .get("results", [])
            or raw.get("results", [])
        )
        if not results:
            continue
        out: list[JobPosting] = []
        seen: set[str] = set()
        for r in results:
            title = r.get("title") or r.get("normTitle") or ""
            company = r.get("company") or r.get("companyName") or ""
            location = r.get("formattedLocation") or r.get("location") or "Melbourne VIC"
            jk = r.get("jobkey") or r.get("jk") or ""
            if not (title and company and jk):
                continue
            url = f"{BASE}/viewjob?jk={jk}"
            snippet = r.get("snippet") or r.get("description") or ""
            if isinstance(snippet, dict):
                snippet = " ".join(snippet.values())
            posted_text = r.get("formattedRelativeTime") or r.get("pubDate") or ""
            posted = _parse_posted(str(posted_text))
            try:
                job = JobPosting(
                    title=title,
                    company=company,
                    location=location,
                    snippet=snippet[:500],
                    posted_date=posted,
                    url=url,
                    source=SourceName.indeed,
                )
            except Exception as exc:
                log.debug("indeed.json_card_skip", reason=str(exc))
                continue
            if job.dedup_key() in seen:
                continue
            seen.add(job.dedup_key())
            out.append(job)
        if out:
            log.info("indeed.json_extraction_succeeded", jobs=len(out))
            return out
    return []


# ── HTTP fetchers ──────────────────────────────────────────────────────────────

async def _fetch_httpx(url: str) -> str:
    settings = get_settings()
    headers = {
        "User-Agent": pick_user_agent(),
        "Accept-Language": "en-AU,en;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    cookie_header = cookie_store.as_httpx_cookie_header("indeed")
    if cookie_header:
        headers["Cookie"] = cookie_header
    async with httpx.AsyncClient(
        headers=headers, timeout=settings.request_timeout_seconds, follow_redirects=True
    ) as client:
        await polite_delay()
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.text


async def _fetch_playwright(url: str) -> str:
    extra_cookies = cookie_store.as_playwright_cookies("indeed") or None
    async with playwright_page(extra_cookies=extra_cookies) as page:
        await polite_delay()
        await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=12_000)
        except Exception:
            pass
        return await page.content()


# ── Source ─────────────────────────────────────────────────────────────────────

@register
class IndeedSource(Source):
    name = SourceName.indeed

    def __init__(self, queries: list[str] | None = None) -> None:
        self.queries = queries or QUERIES

    async def fetch(self) -> SourceResult:
        all_jobs: list[JobPosting] = []
        partial_errors: list[str] = []
        seen: set[str] = set()

        for q in self.queries:
            url = _search_url(q)
            html: str | None = None

            # 1. httpx fast-path (succeeds when session cookies are present)
            has_cookies = cookie_store.has_cookies("indeed")
            try:
                candidate = await _fetch_httpx(url)
                if not _looks_blocked(candidate):
                    html = candidate
                else:
                    log.info("indeed.http_blocked", query=q)
            except Exception as exc:
                level = log.info if has_cookies else log.debug
                level("indeed.httpx_failed_fallback", query=q, error=str(exc))

            # 2. Playwright fallback
            if html is None:
                try:
                    candidate = await _fetch_playwright(url)
                    if _looks_blocked(candidate):
                        log.warning("indeed.playwright_also_blocked", query=q)
                        partial_errors.append(f"{q}: blocked by anti-bot on both httpx and playwright")
                        continue
                    html = candidate
                except Exception as exc2:
                    partial_errors.append(f"{q}: playwright failed: {type(exc2).__name__}: {exc2}")
                    continue

            # 3. CSS parser first, JSON extraction fallback
            jobs = _parse_cards(html)
            if not jobs:
                jobs = _parse_script_json(html)
                if not jobs:
                    log.debug("indeed.no_cards_after_parse", query=q)

            for job in jobs:
                if job.dedup_key() in seen:
                    continue
                seen.add(job.dedup_key())
                all_jobs.append(job)

        return SourceResult(
            name=self.name,
            ok=bool(all_jobs) or not self.queries,
            error="; ".join(partial_errors) if partial_errors else None,
            jobs=all_jobs,
        )
