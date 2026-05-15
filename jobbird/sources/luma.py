"""Luma (lu.ma) events + hackathon scraper.

Luma is a Next.js single-page app — discover pages don't render event lists in
the static HTML, but they embed the hydration payload as ``__NEXT_DATA__`` and
they also publish JSON-LD ``Event`` objects for SEO. We extract both, prefer
JSON-LD when present (cleaner schema), and fall back to ``__NEXT_DATA__``.

We hit three slices of Luma per run:

1. Melbourne city feed — local in-person events
2. Online / remote feed — international virtual events accessible from AU
3. Keyword search for "hackathon", "ai hackathon", … — global pull, dedup later
"""

from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime
from typing import Any, Iterable
from urllib.parse import quote_plus, urljoin

import structlog
from selectolax.parser import HTMLParser

from jobbird.browser import playwright_page, polite_delay
from jobbird.models import Event, Hackathon, SourceName, SourceResult
from jobbird.sources.base import Source
from jobbird.sources.registry import register

log = structlog.get_logger(__name__)

BASE = "https://lu.ma"

HACKATHON_TITLE = re.compile(r"\bhack(athon|s)?\b|\bcode\s+jam\b|\bgame\s+jam\b", re.I)


def _melbourne_feed() -> str:
    return f"{BASE}/melbourne"


def _online_feed() -> str:
    # Luma's "anywhere" discover. Pulling future virtual events globally.
    return f"{BASE}/discover?period=future"


def _keyword_search(keyword: str) -> str:
    return f"{BASE}/discover?keyword={quote_plus(keyword)}"


def _parse_iso(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def _classify(title: str) -> bool:
    """Heuristic: is this a hackathon (vs. a generic event)?"""
    return bool(HACKATHON_TITLE.search(title))


def _ld_json_events(tree: HTMLParser) -> Iterable[dict[str, Any]]:
    """Yield ``Event``-typed JSON-LD blobs from the page."""
    for script in tree.css("script[type='application/ld+json']"):
        try:
            data = json.loads(script.text())
        except (json.JSONDecodeError, ValueError):
            continue
        items = data if isinstance(data, list) else [data]
        if isinstance(data, dict) and "@graph" in data:
            items = data["@graph"]
        for item in items:
            if not isinstance(item, dict):
                continue
            t = item.get("@type")
            if t in ("Event", "SocialEvent", "BusinessEvent", "EducationEvent"):
                yield item


def _next_data_events(tree: HTMLParser) -> Iterable[dict[str, Any]]:
    """Yield event-shaped dicts from Luma's ``__NEXT_DATA__`` blob.

    The schema is undocumented and shifts; we look for any dict with
    ``api_id`` + ``name`` + ``start_at`` keys (the Luma event shape). Yields
    nothing on schema drift rather than blowing up.
    """
    node = tree.css_first("script#__NEXT_DATA__")
    if node is None:
        return
    try:
        payload = json.loads(node.text())
    except (json.JSONDecodeError, ValueError):
        return

    def _walk(o: Any):
        if isinstance(o, dict):
            if (
                "name" in o
                and ("start_at" in o or "startAt" in o)
                and ("url" in o or "slug" in o or "api_id" in o)
            ):
                yield o
            for v in o.values():
                yield from _walk(v)
        elif isinstance(o, list):
            for v in o:
                yield from _walk(v)

    yield from _walk(payload)


def _next_data_to_event_dict(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize a Luma __NEXT_DATA__ event into the JSON-LD-ish shape."""
    name = raw.get("name", "")
    start = raw.get("start_at") or raw.get("startAt") or ""
    end = raw.get("end_at") or raw.get("endAt")
    url = raw.get("url")
    if not url:
        slug = raw.get("slug") or raw.get("api_id")
        if slug:
            url = urljoin(BASE + "/", str(slug))
    geo = raw.get("geo_address_info") or raw.get("location") or {}
    location = ""
    if isinstance(geo, dict):
        location = (
            geo.get("city_state")
            or geo.get("full_address")
            or geo.get("name")
            or ""
        )
    elif isinstance(geo, str):
        location = geo
    host = raw.get("host") or raw.get("hosts") or {}
    organizer = ""
    if isinstance(host, dict):
        organizer = host.get("name") or ""
    elif isinstance(host, list) and host and isinstance(host[0], dict):
        organizer = host[0].get("name") or ""
    return {
        "name": name,
        "startDate": start,
        "endDate": end,
        "url": url,
        "location": {"name": location},
        "organizer": {"name": organizer or "Luma"},
    }


def _parse(html: str) -> tuple[list[Event], list[Hackathon]]:
    tree = HTMLParser(html)
    events: list[Event] = []
    hackathons: list[Hackathon] = []
    seen: set[str] = set()

    candidates: list[dict[str, Any]] = list(_ld_json_events(tree))
    candidates.extend(_next_data_to_event_dict(r) for r in _next_data_events(tree))

    for item in candidates:
        title = (item.get("name") or "").strip()
        url_str = item.get("url") or ""
        start_raw = item.get("startDate") or ""
        if not (title and url_str and start_raw):
            continue
        when = _parse_iso(str(start_raw))
        if when is None:
            continue
        if url_str in seen:
            continue
        seen.add(url_str)

        loc = item.get("location")
        if isinstance(loc, dict):
            location = (
                loc.get("name")
                or loc.get("address")
                or (loc.get("address", {}) if isinstance(loc.get("address"), dict) else "")
                or ""
            )
            if isinstance(location, dict):
                location = location.get("addressLocality") or ""
        else:
            location = str(loc or "")

        org = item.get("organizer", {})
        organizer = (
            org.get("name") if isinstance(org, dict) else (str(org) if org else "Luma")
        ) or "Luma"

        try:
            if _classify(title):
                hackathons.append(
                    Hackathon(
                        title=title,
                        organizer=organizer,
                        start=when.date(),
                        location=location or "Online",
                        url=url_str,
                        source=SourceName.luma,
                    )
                )
            else:
                events.append(
                    Event(
                        title=title,
                        organizer=organizer,
                        start=when,
                        location=location or "Online",
                        url=url_str,
                        source=SourceName.luma,
                    )
                )
        except Exception as exc:  # noqa: BLE001 — keep parsing on bad row
            log.debug("luma.row_skip", reason=str(exc), title=title)

    return events, hackathons


async def _fetch(url: str) -> str:
    async with playwright_page() as page:
        await polite_delay()
        await page.goto(url, wait_until="domcontentloaded")
        try:
            await page.wait_for_load_state("networkidle", timeout=12_000)
        except Exception:
            pass
        # Luma lazy-loads — scroll once to trigger hydration of below-fold cards.
        await page.evaluate("window.scrollBy(0, document.body.scrollHeight)")
        await asyncio.sleep(1.0)
        return await page.content()


@register
class LumaSource(Source):
    name = SourceName.luma

    def __init__(
        self,
        *,
        hackathon_keywords: list[str] | None = None,
        include_remote: bool = True,
    ) -> None:
        self.hackathon_keywords = hackathon_keywords or [
            "hackathon",
            "ai hackathon",
            "student hackathon",
        ]
        self.include_remote = include_remote

    def _urls(self) -> list[str]:
        urls = [_melbourne_feed()]
        if self.include_remote:
            urls.append(_online_feed())
        urls.extend(_keyword_search(k) for k in self.hackathon_keywords)
        return urls

    async def fetch(self) -> SourceResult:
        events: list[Event] = []
        hackathons: list[Hackathon] = []
        errors: list[str] = []
        seen: set[str] = set()

        for url in self._urls():
            try:
                html = await _fetch(url)
            except Exception as exc:
                errors.append(f"{url}: {type(exc).__name__}: {exc}")
                continue
            e, h = _parse(html)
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
