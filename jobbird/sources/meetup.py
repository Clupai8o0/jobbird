from __future__ import annotations

import asyncio
import json
from datetime import datetime
from urllib.parse import quote_plus, urljoin

import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.models import Event, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register


log = structlog.get_logger(__name__)

BASE = "https://www.meetup.com"
QUERIES = ["software engineering", "python", "javascript", "AI machine learning"]


def _search_url(q: str) -> str:
    return f"{BASE}/find/?keywords={quote_plus(q)}&location=au--vic--Melbourne&source=EVENTS"


def _parse_iso(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def _parse_events(html: str) -> list[Event]:
    tree = HTMLParser(html)
    out: list[Event] = []
    seen: set[str] = set()

    # Meetup renders server-side JSON into script tags; try that first.
    for script in tree.css("script[type='application/ld+json']"):
        try:
            data = json.loads(script.text())
            if not isinstance(data, dict):
                continue
            items = data if isinstance(data, list) else [data]
            if "@graph" in data:
                items = data["@graph"]
            for item in items:
                if item.get("@type") not in ("Event", "SocialEvent"):
                    continue
                title = item.get("name", "")
                url_str = item.get("url", "")
                start_str = item.get("startDate", "")
                org = item.get("organizer", {})
                organizer = org.get("name", "Meetup") if isinstance(org, dict) else str(org)
                if not (title and url_str and start_str):
                    continue
                when = _parse_iso(start_str)
                if when is None:
                    continue
                if url_str in seen:
                    continue
                seen.add(url_str)
                try:
                    out.append(
                        Event(
                            title=title,
                            organizer=organizer,
                            start=when,
                            location="Melbourne",
                            url=url_str,
                            source=SourceName.meetup,
                        )
                    )
                except Exception as exc:
                    log.debug("meetup.ld_json_skip", reason=str(exc))
        except Exception:
            continue

    # CSS fallback for partially rendered content.
    for card in tree.css("a[href*='/events/'], div[id^='ebox-']"):
        href = card.attributes.get("href", "") if card.tag == "a" else ""
        if not href:
            link = card.css_first("a[href*='/events/']")
            href = link.attributes.get("href", "") if link else ""
        if not href:
            continue
        url = urljoin(BASE + "/", href)
        title_el = card.css_first("h2, h3, [class*='eventName'], [class*='event-name']")
        title = title_el.text(strip=True) if title_el else ""
        if not title:
            continue
        time_el = card.css_first("time")
        when = _parse_iso(time_el.attributes.get("datetime", "")) if time_el else None
        if when is None:
            continue
        org_el = card.css_first("[data-event-label='group-name'], [class*='group'], p")
        organizer = org_el.text(strip=True) if org_el else "Meetup"
        key = str(url)
        if key in seen:
            continue
        seen.add(key)
        try:
            out.append(
                Event(
                    title=title,
                    organizer=organizer,
                    start=when,
                    location="Melbourne",
                    url=url,
                    source=SourceName.meetup,
                )
            )
        except Exception as exc:
            log.debug("meetup.card_skip", reason=str(exc))

    return out


@register
class MeetupSource(Source):
    name = SourceName.meetup

    def __init__(self, queries: list[str] | None = None) -> None:
        self.queries = queries or QUERIES

    async def fetch(self) -> SourceResult:
        events: list[Event] = []
        errors: list[str] = []
        seen: set[str] = set()

        for q in self.queries:
            url = _search_url(q)
            try:
                async with playwright_page() as page:
                    await polite_delay()
                    await page.goto(url, wait_until="domcontentloaded")
                    try:
                        await page.wait_for_load_state("networkidle", timeout=12_000)
                    except Exception:
                        pass
                    # Scroll to trigger lazy-load.
                    await page.evaluate("window.scrollBy(0, document.body.scrollHeight / 2)")
                    await asyncio.sleep(1.5)
                    html = await page.content()
            except Exception as exc:
                errors.append(f"{q}: {type(exc).__name__}: {exc}")
                continue

            for ev in _parse_events(html):
                key = str(ev.url)
                if key in seen:
                    continue
                seen.add(key)
                events.append(ev)

        return SourceResult(
            name=self.name,
            ok=bool(events) or not errors,
            error="; ".join(errors) if errors else None,
            events=events,
        )
