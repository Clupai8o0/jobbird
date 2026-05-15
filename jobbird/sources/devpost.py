"""Devpost hackathon scraper — global, online + in-person.

Devpost exposes an internal-ish JSON endpoint that powers their hackathon
listing UI: ``https://devpost.com/api/hackathons``. It returns paginated
``hackathons`` records with ``title``, ``submission_period_dates``, ``url``,
``location``, and a few status flags. We use httpx directly — no Playwright
needed, no anti-bot — and dedup by URL.

This is the primary source for *international remote* hackathons. Devpost runs
nearly every meaningful online student/AI hackathon, so flipping it on widens
the hackathon panel from "what's in Melbourne this week" to "what's open to me
globally for the next 60 days".
"""

from __future__ import annotations

import re
from datetime import date, datetime
from urllib.parse import urljoin

import httpx
import structlog

from jobbird.browser import pick_user_agent, polite_delay
from jobbird.config import get_settings
from jobbird.models import Hackathon, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register

log = structlog.get_logger(__name__)

API = "https://devpost.com/api/hackathons"
PAGE_SIZE = 25
MAX_PAGES = 4  # 100 hackathons is plenty — the brief only surfaces ~5

# Devpost ranges look like: "Aug 26 - Sep 28, 2024" or "Mar 1 - 14, 2025".
_RANGE_PAT = re.compile(
    r"(?P<m1>[A-Za-z]+)\s+(?P<d1>\d{1,2})\s*[-–—]\s*"
    r"(?:(?P<m2>[A-Za-z]+)\s+)?(?P<d2>\d{1,2}),?\s+(?P<y>\d{4})"
)


def _parse_dates(label: str) -> tuple[date | None, date | None]:
    """Parse Devpost's free-text submission window into (start, end)."""
    m = _RANGE_PAT.search(label)
    if not m:
        return None, None
    try:
        year = int(m.group("y"))
        m1 = m.group("m1")
        m2 = m.group("m2") or m1
        start = datetime.strptime(f"{m1} {m.group('d1')} {year}", "%b %d %Y").date()
    except ValueError:
        try:
            start = datetime.strptime(
                f"{m.group('m1')} {m.group('d1')} {m.group('y')}", "%B %d %Y"
            ).date()
        except ValueError:
            return None, None
    try:
        end = datetime.strptime(f"{m2} {m.group('d2')} {m.group('y')}", "%b %d %Y").date()
    except ValueError:
        try:
            end = datetime.strptime(
                f"{m2} {m.group('d2')} {m.group('y')}", "%B %d %Y"
            ).date()
        except ValueError:
            end = None
    return start, end


def _page_url(page: int, *, status: str = "open", challenge_type: str | None = None) -> str:
    """``challenge_type`` of ``"online"`` returns only virtual hackathons."""
    params = [f"page={page}", f"per_page={PAGE_SIZE}", f"status[]={status}"]
    if challenge_type:
        params.append(f"challenge_type[]={challenge_type}")
    return f"{API}?{'&'.join(params)}"


def _hackathon_from_row(row: dict) -> Hackathon | None:
    title = (row.get("title") or "").strip()
    url = row.get("url") or ""
    if not (title and url):
        return None
    if url.startswith("//"):
        url = "https:" + url
    elif url.startswith("/"):
        url = urljoin("https://devpost.com/", url)

    label = row.get("submission_period_dates") or row.get("time_left_to_submission") or ""
    start, end = _parse_dates(label)
    if start is None:
        # No parseable date — Devpost's "open" filter still tells us it's live,
        # so use today as a permissive default. The pipeline horizon will keep
        # it in-window without falsely backdating.
        start = date.today()

    org = (row.get("organization_name") or row.get("organization_url") or "Devpost").strip()
    locations = row.get("displayed_location") or {}
    if isinstance(locations, dict):
        location = locations.get("location") or "Online"
    else:
        location = str(locations) if locations else "Online"

    try:
        return Hackathon(
            title=title,
            organizer=org or "Devpost",
            start=start,
            end=end,
            location=location,
            url=url,
            source=SourceName.devpost,
        )
    except Exception as exc:  # noqa: BLE001 — bad row, skip not raise
        log.debug("devpost.row_skip", reason=str(exc), title=title)
        return None


async def _fetch_page(client: httpx.AsyncClient, url: str) -> list[dict]:
    await polite_delay()
    resp = await client.get(url)
    resp.raise_for_status()
    payload = resp.json()
    return payload.get("hackathons", []) or []


@register
class DevpostSource(Source):
    name = SourceName.devpost

    def __init__(self, *, online_only: bool = False) -> None:
        self.online_only = online_only

    async def fetch(self) -> SourceResult:
        settings = get_settings()
        hackathons: list[Hackathon] = []
        errors: list[str] = []
        seen_urls: set[str] = set()

        headers = {
            "User-Agent": pick_user_agent(),
            "Accept": "application/json",
            "Accept-Language": "en-AU,en;q=0.9",
        }
        challenge_filter = "online" if self.online_only else None

        async with httpx.AsyncClient(
            headers=headers,
            timeout=settings.request_timeout_seconds,
            follow_redirects=True,
        ) as client:
            for page in range(1, MAX_PAGES + 1):
                url = _page_url(page, status="open", challenge_type=challenge_filter)
                try:
                    rows = await _fetch_page(client, url)
                except Exception as exc:  # noqa: BLE001
                    errors.append(f"page {page}: {type(exc).__name__}: {exc}")
                    break
                if not rows:
                    break
                for row in rows:
                    hack = _hackathon_from_row(row)
                    if hack is None:
                        continue
                    key = str(hack.url)
                    if key in seen_urls:
                        continue
                    seen_urls.add(key)
                    hackathons.append(hack)
                if len(rows) < PAGE_SIZE:
                    break

        return SourceResult(
            name=self.name,
            ok=bool(hackathons) or not errors,
            error="; ".join(errors) if errors else None,
            hackathons=hackathons,
        )
