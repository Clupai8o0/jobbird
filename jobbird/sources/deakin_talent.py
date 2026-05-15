from __future__ import annotations

from urllib.parse import urljoin

import keyring
import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import JobPosting, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)


BASE = "https://talent.deakin.edu.au"
SEARCH_URL = f"{BASE}/leap/jobs.html"

LOGIN_MARKERS = ("sign in", "log in", "/student/login")


class SessionExpired(RuntimeError):
    pass


def _load_cookie() -> str | None:
    s = get_settings()
    value = keyring.get_password(s.keychain_service, s.deakin_cookie_key)
    return value or None


def _parse_cards(html: str) -> list[JobPosting]:
    tree = HTMLParser(html)
    out: list[JobPosting] = []
    seen: set[str] = set()
    for card in tree.css("a.card-job"):
        href = card.attributes.get("href", "")
        if not href:
            continue
        url = urljoin(BASE, href)
        details = card.css_first("div.card-job-details")
        if not details:
            continue
        title_el = details.css_first("h2")
        title = title_el.text(strip=True) if title_el else ""
        if not title:
            continue
        company_el = details.css_first("p.card-job-org")
        company = company_el.text(strip=True) if company_el else "DeakinTalent listing"
        spec_el = details.css_first("p.card-job-spec")
        spec = spec_el.text(strip=True) if spec_el else ""
        # spec format: "Type | Location | ..."
        parts = [p.strip() for p in spec.split("|")]
        location = parts[1] if len(parts) > 1 else "Melbourne VIC"
        snippet = spec

        try:
            job = JobPosting(
                title=title,
                company=company,
                location=location,
                snippet=snippet,
                url=url,
                source=SourceName.deakin_talent,
            )
        except Exception as exc:
            log.debug("deakin.card_skip", reason=str(exc))
            continue
        if job.dedup_key() in seen:
            continue
        seen.add(job.dedup_key())
        out.append(job)
    return out


def _looks_logged_out(html: str, final_url: str) -> bool:
    lower = html.lower()
    if "/student/login" in final_url.lower():
        return True
    return ("log in to view" in lower) or ("sign in to view" in lower)


async def _fetch(cookie_value: str) -> tuple[str, str]:
    cookies = [
        {
            "name": "JSESSIONID",
            "value": cookie_value,
            "domain": "talent.deakin.edu.au",
            "path": "/",
            "httpOnly": True,
            "secure": True,
        }
    ]
    async with playwright_page(extra_cookies=cookies) as page:
        await polite_delay()
        response = await page.goto(SEARCH_URL, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=10_000)
        except Exception:
            pass
        final_url = response.url if response else SEARCH_URL
        html = await page.content()
        return html, final_url


@register
class DeakinTalentSource(Source):
    name = SourceName.deakin_talent

    async def fetch(self) -> SourceResult:
        cookie = _load_cookie()
        if not cookie:
            return SourceResult(
                name=self.name,
                ok=False,
                error=(
                    "No DeakinTalent session cookie in Keychain. "
                    "Run `uv run python scripts/refresh_deakin_cookie.py` to set it."
                ),
            )
        html, final_url = await _fetch(cookie)
        if _looks_logged_out(html, final_url):
            return SourceResult(
                name=self.name,
                ok=False,
                error=(
                    "DeakinTalent session expired. "
                    "Run `uv run python scripts/refresh_deakin_cookie.py` to update."
                ),
            )
        jobs = _parse_cards(html)
        return SourceResult(name=self.name, ok=True, jobs=jobs)
