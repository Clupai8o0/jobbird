from __future__ import annotations

from urllib.parse import urljoin

import keyring
import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import JobPosting, SourceName, SourceResult
from jobbird.runtime_config import DeakinTalentOptions
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)


BASE = "https://talent.deakin.edu.au"
JOBS_PATH = "/leap/jobs.html"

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


async def _fetch(cookie_value: str, query: str) -> tuple[str, str]:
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
    url = f"{BASE}{JOBS_PATH}{query}"
    async with playwright_page(extra_cookies=cookies) as page:
        await polite_delay()
        response = await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=10_000)
        except Exception:
            pass
        final_url = response.url if response else url
        html = await page.content()
        return html, final_url


def _enabled_categories(
    options: DeakinTalentOptions,
) -> list[tuple[str, str]]:
    """Return ``(label, query_string)`` pairs for each enabled category."""
    out: list[tuple[str, str]] = []
    if options.scrape_jobs:
        out.append(("jobs", options.jobs_query))
    if options.scrape_internships:
        out.append(("internships", options.internships_query))
    if options.scrape_student_jobs:
        out.append(("student_jobs", options.student_jobs_query))
    return out


@register
class DeakinTalentSource(Source):
    name = SourceName.deakin_talent

    def __init__(self, options: DeakinTalentOptions | None = None) -> None:
        self.options = options or DeakinTalentOptions()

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

        categories = _enabled_categories(self.options)
        if not categories:
            return SourceResult(
                name=self.name,
                ok=True,
                jobs=[],
                error="All DeakinTalent categories disabled — nothing fetched.",
            )

        all_jobs: list[JobPosting] = []
        seen: set[str] = set()
        partial_errors: list[str] = []

        for label, query in categories:
            try:
                html, final_url = await _fetch(cookie, query)
            except Exception as exc:  # noqa: BLE001 — one category failing should not kill the others
                partial_errors.append(f"{label}: {type(exc).__name__}: {exc}")
                continue
            if _looks_logged_out(html, final_url):
                # An expired session affects every category — bail and surface
                # the refresh instruction once.
                return SourceResult(
                    name=self.name,
                    ok=False,
                    error=(
                        "DeakinTalent session expired. "
                        "Run `uv run python scripts/refresh_deakin_cookie.py` to update."
                    ),
                )
            for job in _parse_cards(html):
                key = job.dedup_key()
                if key in seen:
                    continue
                seen.add(key)
                all_jobs.append(job)

        return SourceResult(
            name=self.name,
            ok=True,
            jobs=all_jobs,
            error="; ".join(partial_errors) if partial_errors else None,
        )
