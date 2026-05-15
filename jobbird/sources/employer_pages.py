from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urljoin

import httpx
import structlog
import yaml
from selectolax.parser import HTMLParser

from jobbird.browser import pick_user_agent, playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import JobPosting, SourceName, SourceResult, VisaStatus
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

DEFAULT_SELECTORS = Path(__file__).parent / "employer_selectors.yaml"

GREENHOUSE_API = "https://boards-api.greenhouse.io/v1/boards/{slug}/jobs"
LEVER_API = "https://api.lever.co/v0/postings/{slug}"

# Titles we skip even at target employers (non-engineering roles scraped in bulk).
_SKIP_TITLE_FRAGMENTS = (
    "recruiter", "recruiting", "talent acquisition",
    "office manager", "executive assistant", "accounting",
    "legal counsel", "marketing", "sales", "finance analyst",
    "product design", "content writer", "copywriter",
)


def _is_tech_title(title: str) -> bool:
    t = title.lower()
    return any(kw in t for kw in (
        "engineer", "developer", "software", "backend", "frontend", "fullstack",
        "full stack", "full-stack", "data", "machine learning", "ml", "ai",
        "platform", "infrastructure", "devops", "sre", "site reliability",
        "security", "analyst", "scientist", "intern", "graduate", "junior",
        "cloud", "mobile", "ios", "android", "architecture", "qa", "test",
    ))


def _is_skip_title(title: str) -> bool:
    t = title.lower()
    return any(frag in t for frag in _SKIP_TITLE_FRAGMENTS)


def _load_employers(path: Path = DEFAULT_SELECTORS) -> list[dict]:
    data = yaml.safe_load(path.read_text())
    return data.get("employers", [])


def _first_text(node, selector: str) -> str:
    if not selector:
        return ""
    el = node.css_first(selector)
    return el.text(strip=True) if el is not None else ""


def _first_attr(node, selector: str, attr: str) -> str:
    if not selector:
        return ""
    el = node.css_first(selector)
    if el is None:
        return ""
    return el.attributes.get(attr) or ""


# ── Greenhouse API ─────────────────────────────────────────────────────────────

async def _fetch_greenhouse(entry: dict) -> list[JobPosting]:
    slug = entry.get("greenhouse_slug", "")
    if not slug:
        raise ValueError(f"greenhouse_slug missing for entry: {entry.get('name')}")

    location_filter = [s.lower() for s in entry.get("location_filter", ["australia", "melbourne"])]
    settings = get_settings()
    url = GREENHOUSE_API.format(slug=slug)

    async with httpx.AsyncClient(
        headers={"User-Agent": pick_user_agent(), "Accept": "application/json"},
        timeout=settings.request_timeout_seconds,
        follow_redirects=True,
    ) as client:
        await polite_delay()
        resp = await client.get(url, params={"content": "true"})
        resp.raise_for_status()
        data = resp.json()

    jobs: list[JobPosting] = []
    for j in data.get("jobs", []):
        title: str = j.get("title", "")
        if not title:
            continue
        if not _is_tech_title(title) or _is_skip_title(title):
            continue

        loc_obj = j.get("location") or {}
        loc_str: str = loc_obj.get("name", "") if isinstance(loc_obj, dict) else str(loc_obj)
        offices = j.get("offices") or []
        office_names = " ".join(o.get("name", "") for o in offices if isinstance(o, dict))
        loc_combined = (loc_str + " " + office_names).lower()

        if not any(f in loc_combined for f in location_filter):
            continue

        # Strip HTML from description for snippet (replace tags with spaces to
        # avoid words from adjacent inline elements merging together).
        snippet = ""
        raw_content = j.get("content") or ""
        if raw_content:
            snippet = re.sub(r"<[^>]+>", " ", raw_content)
            snippet = re.sub(r"\s+", " ", snippet)
            snippet = re.sub(r"\s+([.,!?;:])", r"\1", snippet).strip()[:500]

        abs_url = j.get("absolute_url") or ""
        if not abs_url:
            continue

        try:
            jobs.append(
                JobPosting(
                    title=title,
                    company=entry["name"],
                    location=loc_str or "Australia",
                    snippet=snippet,
                    url=abs_url,
                    source=SourceName.employer_pages,
                    visa=VisaStatus.unclear,
                )
            )
        except Exception as exc:
            log.debug("employer_pages.greenhouse_skip", company=entry["name"], reason=str(exc))

    log.info("employer_pages.greenhouse_fetched", company=entry["name"], jobs=len(jobs))
    return jobs


async def _fetch_lever(entry: dict) -> list[JobPosting]:
    slug = entry.get("lever_slug", "")
    if not slug:
        raise ValueError(f"lever_slug missing for entry: {entry.get('name')}")

    location_filter = [s.lower() for s in entry.get("location_filter", ["australia", "melbourne"])]
    settings = get_settings()
    url = LEVER_API.format(slug=slug)

    async with httpx.AsyncClient(
        headers={"User-Agent": pick_user_agent(), "Accept": "application/json"},
        timeout=settings.request_timeout_seconds,
        follow_redirects=True,
    ) as client:
        await polite_delay()
        resp = await client.get(url, params={"mode": "json"})
        resp.raise_for_status()
        data = resp.json()

    jobs: list[JobPosting] = []
    for j in data:
        title: str = j.get("text", "")
        if not title:
            continue
        if not _is_tech_title(title) or _is_skip_title(title):
            continue

        categories = j.get("categories") or {}
        loc_str: str = categories.get("location", "")
        if not any(f in loc_str.lower() for f in location_filter):
            continue

        hosted_url = j.get("hostedUrl") or ""
        if not hosted_url:
            continue

        snippet = ""
        raw = j.get("descriptionPlain") or j.get("description") or ""
        if raw:
            snippet = re.sub(r"<[^>]+>", " ", raw)
            snippet = re.sub(r"\s+", " ", snippet).strip()[:500]

        try:
            jobs.append(
                JobPosting(
                    title=title,
                    company=entry["name"],
                    location=loc_str or "Australia",
                    snippet=snippet,
                    url=hosted_url,
                    source=SourceName.employer_pages,
                    visa=VisaStatus.unclear,
                )
            )
        except Exception as exc:
            log.debug("employer_pages.lever_skip", company=entry["name"], reason=str(exc))

    log.info("employer_pages.lever_fetched", company=entry["name"], jobs=len(jobs))
    return jobs


async def _fetch_post(entry: dict) -> str:
    settings = get_settings()
    headers = {"User-Agent": pick_user_agent(), "Accept-Language": "en-AU,en;q=0.9"}
    async with httpx.AsyncClient(
        headers=headers, timeout=settings.request_timeout_seconds, follow_redirects=True
    ) as client:
        await polite_delay()
        resp = await client.post(entry["url"], data=entry.get("post_data", {}))
        resp.raise_for_status()
        return resp.text


# ── HTML-based (httpx / playwright) ───────────────────────────────────────────

def _parse_cards(html: str, entry: dict, page_url: str) -> list[JobPosting]:
    tree = HTMLParser(html)
    cards = tree.css(entry["card_selector"])
    out: list[JobPosting] = []
    for card in cards:
        title = _first_text(card, entry.get("title_selector", ""))
        if not title:
            continue
        href = _first_attr(card, entry.get("link_selector", "a"), "href")
        if not href:
            href = card.attributes.get("href") or ""
        if not href:
            continue
        url = urljoin(page_url, href)
        location = _first_text(card, entry.get("location_selector", "")) or "Australia"
        try:
            out.append(
                JobPosting(
                    title=title,
                    company=entry["name"],
                    location=location,
                    snippet="",
                    url=url,
                    source=SourceName.employer_pages,
                    visa=VisaStatus.unclear,
                )
            )
        except Exception as exc:
            log.debug("employer_pages.card_skip", company=entry["name"], reason=str(exc))
    return out


async def _fetch_httpx(entry: dict) -> str:
    settings = get_settings()
    headers = {"User-Agent": pick_user_agent(), "Accept-Language": "en-AU,en;q=0.9"}
    async with httpx.AsyncClient(
        headers=headers, timeout=settings.request_timeout_seconds, follow_redirects=True
    ) as client:
        await polite_delay()
        resp = await client.get(entry["url"])
        resp.raise_for_status()
        return resp.text


async def _fetch_playwright(entry: dict) -> str:
    async with playwright_page() as page:
        await polite_delay()
        await page.goto(entry["url"], wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=12_000)
        except Exception:
            pass
        return await page.content()


# ── Source ─────────────────────────────────────────────────────────────────────

@register
class EmployerPagesSource(Source):
    name = SourceName.employer_pages

    def __init__(self, selectors_path: Path = DEFAULT_SELECTORS) -> None:
        self._selectors_path = selectors_path

    async def fetch(self) -> SourceResult:
        employers = _load_employers(self._selectors_path)
        jobs: list[JobPosting] = []
        partial_errors: list[str] = []

        for entry in employers:
            engine = entry.get("engine", "httpx")
            try:
                if engine == "greenhouse_api":
                    employer_jobs = await _fetch_greenhouse(entry)
                    if not employer_jobs:
                        log.info("employer_pages.greenhouse_no_match", company=entry["name"])
                    jobs.extend(employer_jobs)
                    continue

                if engine == "lever_api":
                    employer_jobs = await _fetch_lever(entry)
                    if not employer_jobs:
                        log.info("employer_pages.lever_no_match", company=entry["name"])
                    jobs.extend(employer_jobs)
                    continue

                if engine == "playwright":
                    html = await _fetch_playwright(entry)
                elif engine == "post":
                    html = await _fetch_post(entry)
                else:
                    html = await _fetch_httpx(entry)
            except Exception as exc:
                msg = f"{entry['name']}: {type(exc).__name__}: {exc}"
                log.warning("employer_pages.fetch_failed", detail=msg)
                partial_errors.append(msg)
                continue

            cards = _parse_cards(html, entry, entry["url"])
            if not cards:
                log.warning("employer_pages.no_cards", company=entry["name"])
                partial_errors.append(f"{entry['name']}: 0 cards (selector drift?)")
            jobs.extend(cards)

        ok = bool(jobs) or not employers
        return SourceResult(
            name=self.name,
            ok=ok,
            error="; ".join(partial_errors) if partial_errors else None,
            jobs=jobs,
        )
