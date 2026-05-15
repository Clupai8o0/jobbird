from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime
from urllib.parse import urljoin

import httpx
import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import pick_user_agent, playwright_page, polite_delay
from jobbird.config import get_settings
from jobbird.models import Event, Hackathon, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

BASE = "https://www.eventbrite.com.au"
BASE_GLOBAL = "https://www.eventbrite.com"

# Local event keywords (Melbourne-restricted queries — meetups, in-person events).
EVENT_QUERIES = [
    "software-engineering",
    "tech-meetup",
    "python",
]

# Hackathon keywords pulled both locally and globally (online-format friendly).
HACKATHON_QUERIES = [
    "hackathon",
    "student-hackathon",
    "ai-hackathon",
]

# Back-compat for callers that don't pass an override.
QUERIES = EVENT_QUERIES + HACKATHON_QUERIES

HACKATHON_TITLE = re.compile(r"\bhack(athon)?\b|\bcode\s+jam\b", re.I)


def _melbourne_url(q: str) -> str:
    return f"{BASE}/d/australia--melbourne/{q}/"


def _online_url(q: str) -> str:
    """Eventbrite's global online-events feed for a keyword.

    The ``--online`` location slug returns virtual-only events from anywhere,
    which is what we want for "remote international hackathons".
    """
    return f"{BASE_GLOBAL}/d/online/{q}/"


def _search_url(q: str) -> str:
    """Default search URL — kept for compatibility with existing callers."""
    return _melbourne_url(q)


def _parse_iso(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def _parse_html(html: str) -> tuple[list[Event], list[Hackathon]]:
    tree = HTMLParser(html)
    events: list[Event] = []
    hackathons: list[Hackathon] = []
    seen: set[str] = set()

    # Try JSON-LD structured data (Eventbrite embeds this reliably).
    for script in tree.css("script[type='application/ld+json']"):
        try:
            data = json.loads(script.text())
            items = data if isinstance(data, list) else [data]
            if isinstance(data, dict) and "@graph" in data:
                items = data["@graph"]
            for item in items:
                if item.get("@type") not in ("Event", "SocialEvent", "BusinessEvent"):
                    continue
                title = item.get("name", "")
                url_str = item.get("url", "")
                start_str = item.get("startDate", "")
                org = item.get("organizer", {})
                organizer = org.get("name", "Eventbrite") if isinstance(org, dict) else str(org)
                if not (title and url_str and start_str):
                    continue
                when = _parse_iso(start_str)
                if when is None:
                    continue
                if url_str in seen:
                    continue
                seen.add(url_str)
                try:
                    if HACKATHON_TITLE.search(title):
                        hackathons.append(
                            Hackathon(
                                title=title,
                                organizer=organizer,
                                start=when.date(),
                                location="Melbourne",
                                url=url_str,
                                source=SourceName.eventbrite,
                            )
                        )
                    else:
                        events.append(
                            Event(
                                title=title,
                                organizer=organizer,
                                start=when,
                                location="Melbourne",
                                url=url_str,
                                source=SourceName.eventbrite,
                            )
                        )
                except Exception as exc:
                    log.debug("eventbrite.ld_json_skip", reason=str(exc))
        except Exception:
            continue

    # CSS fallback — multiple selector patterns across Eventbrite versions.
    card_selectors = (
        "article[data-testid='search-event-card']",
        "div[data-testid='event-card']",
        "article.eds-event-card-content",
        "a[href*='/e/']",
    )
    for sel in card_selectors:
        for card in tree.css(sel):
            href = card.attributes.get("href", "") if card.tag == "a" else ""
            if not href:
                link = card.css_first("a[href*='/e/']")
                href = link.attributes.get("href", "") if link else ""
            if not href:
                continue
            url = urljoin(BASE + "/", href)
            if str(url) in seen:
                continue
            title_el = card.css_first("h2, h3, [data-testid='event-title']")
            title = title_el.text(strip=True) if title_el else ""
            if not title:
                continue
            time_el = card.css_first("time")
            when = _parse_iso(time_el.attributes.get("datetime", "")) if time_el else None
            if when is None:
                continue
            org_el = card.css_first("[data-testid='organizer-name'], .eds-text-bm")
            organizer = org_el.text(strip=True) if org_el else "Eventbrite"
            seen.add(str(url))
            try:
                if HACKATHON_TITLE.search(title):
                    hackathons.append(
                        Hackathon(
                            title=title,
                            organizer=organizer,
                            start=when.date(),
                            location="Melbourne",
                            url=str(url),
                            source=SourceName.eventbrite,
                        )
                    )
                else:
                    events.append(
                        Event(
                            title=title,
                            organizer=organizer,
                            start=when,
                            location="Melbourne",
                            url=str(url),
                            source=SourceName.eventbrite,
                        )
                    )
            except Exception as exc:
                log.debug("eventbrite.card_skip", reason=str(exc))

    return events, hackathons


async def _fetch_httpx(url: str) -> str:
    settings = get_settings()
    async with httpx.AsyncClient(
        headers={"User-Agent": pick_user_agent(), "Accept-Language": "en-AU,en;q=0.9"},
        timeout=settings.request_timeout_seconds,
        follow_redirects=True,
    ) as client:
        await polite_delay()
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.text


async def _fetch_playwright(url: str) -> str:
    async with playwright_page() as page:
        await polite_delay()
        await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=12_000)
        except Exception:
            pass
        await page.evaluate("window.scrollBy(0, document.body.scrollHeight / 2)")
        await asyncio.sleep(1.0)
        return await page.content()


@register
class EventbriteSource(Source):
    name = SourceName.eventbrite

    def __init__(
        self,
        queries: list[str] | None = None,
        *,
        event_queries: list[str] | None = None,
        hackathon_queries: list[str] | None = None,
        include_remote_hackathons: bool = True,
    ) -> None:
        # Legacy single-list constructor still works; if given, we treat the
        # whole list as Melbourne-only (old behaviour). The new split allows
        # global hackathons to ride alongside Melbourne-only event keywords.
        if queries is not None:
            self.event_queries = list(queries)
            self.hackathon_queries: list[str] = []
        else:
            self.event_queries = list(event_queries or EVENT_QUERIES)
            self.hackathon_queries = list(hackathon_queries or HACKATHON_QUERIES)
        self.include_remote_hackathons = include_remote_hackathons

    def _planned_urls(self) -> list[str]:
        urls: list[str] = []
        # Melbourne local: both event keywords and hackathon keywords.
        for q in self.event_queries:
            urls.append(_melbourne_url(q))
        for q in self.hackathon_queries:
            urls.append(_melbourne_url(q))
        # Global online hackathons — only when explicitly enabled.
        if self.include_remote_hackathons:
            for q in self.hackathon_queries:
                urls.append(_online_url(q))
        return urls

    async def fetch(self) -> SourceResult:
        events: list[Event] = []
        hackathons: list[Hackathon] = []
        errors: list[str] = []
        seen: set[str] = set()

        for url in self._planned_urls():
            html: str | None = None

            # httpx fast-path
            try:
                html = await _fetch_httpx(url)
            except Exception as exc:
                log.info("eventbrite.httpx_failed", url=url, error=str(exc))

            # Parse; if empty fall back to Playwright
            if html:
                e, h = _parse_html(html)
                if not e and not h:
                    log.info("eventbrite.httpx_no_results_playwright_fallback", url=url)
                    html = None

            if html is None:
                try:
                    html = await _fetch_playwright(url)
                except Exception as exc:
                    errors.append(f"{url}: playwright: {type(exc).__name__}: {exc}")
                    continue

            e, h = _parse_html(html)
            for ev in e:
                if str(ev.url) not in seen:
                    seen.add(str(ev.url))
                    events.append(ev)
            for hk in h:
                if str(hk.url) not in seen:
                    seen.add(str(hk.url))
                    hackathons.append(hk)

        return SourceResult(
            name=self.name,
            ok=bool(events or hackathons) or not errors,
            error="; ".join(errors) if errors else None,
            events=events,
            hackathons=hackathons,
        )
