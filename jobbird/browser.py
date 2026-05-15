"""Playwright session helpers with stealth, UA rotation, retry."""

from __future__ import annotations

import asyncio
import random
from contextlib import asynccontextmanager
from typing import AsyncIterator

import structlog

from jobbird.config import get_settings


log = structlog.get_logger(__name__)


# Rotated per session. Real strings from current desktop Chromium/Firefox builds.
USER_AGENTS = [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0",
]


VIEWPORTS = [
    {"width": 1440, "height": 900},
    {"width": 1536, "height": 864},
    {"width": 1680, "height": 1050},
    {"width": 1920, "height": 1080},
]


def pick_user_agent() -> str:
    return random.choice(USER_AGENTS)


def pick_viewport() -> dict[str, int]:
    return random.choice(VIEWPORTS)


async def polite_delay() -> None:
    s = get_settings()
    delay = random.uniform(s.request_delay_min_seconds, s.request_delay_max_seconds)
    log.debug("polite_delay", seconds=round(delay, 2))
    await asyncio.sleep(delay)


@asynccontextmanager
async def playwright_page(
    *,
    user_agent: str | None = None,
    viewport: dict[str, int] | None = None,
    extra_cookies: list[dict] | None = None,
) -> AsyncIterator:
    """Yield a Playwright page with stealth applied.

    Use as: ``async with playwright_page() as page: await page.goto(...)``.
    """
    # Imported lazily — keeps import cost off non-Playwright code paths.
    from playwright.async_api import async_playwright
    try:
        from playwright_stealth import stealth_async  # type: ignore
    except ImportError:
        stealth_async = None  # type: ignore

    ua = user_agent or pick_user_agent()
    vp = viewport or pick_viewport()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            context = await browser.new_context(user_agent=ua, viewport=vp)
            if extra_cookies:
                await context.add_cookies(extra_cookies)
            page = await context.new_page()
            if stealth_async is not None:
                await stealth_async(page)
            yield page
        finally:
            await browser.close()
