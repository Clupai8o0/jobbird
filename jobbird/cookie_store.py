"""In-memory cookie store for job-site sessions.

Cookies arrive via POST /api/cookies (from the browser extension) and are
consumed by the scrapers in the same process. Key cookies for LinkedIn and
Deakin Talent are also persisted to the system keyring so they survive a
server restart.
"""
from __future__ import annotations

from typing import Any

import keyring
import structlog

from jobbird.config import get_settings


log = structlog.get_logger(__name__)

VALID_SITES = {"indeed", "linkedin", "deakin_talent"}

_store: dict[str, list[dict[str, Any]]] = {}


def set_cookies(site: str, cookies: list[dict[str, Any]]) -> None:
    _store[site] = cookies
    _persist_to_keyring(site, cookies)
    log.info("cookie_store.set", site=site, count=len(cookies))


def get_cookies(site: str) -> list[dict[str, Any]]:
    if site not in _store:
        _load_from_keyring(site)
    return _store.get(site, [])


def as_httpx_cookie_header(site: str) -> str | None:
    cookies = get_cookies(site)
    if not cookies:
        return None
    return "; ".join(f"{c['name']}={c['value']}" for c in cookies)


def as_playwright_cookies(site: str, domain_override: str | None = None) -> list[dict]:
    """Return cookies in Playwright's add_cookies format."""
    cookies = get_cookies(site)
    _DOMAIN = {
        "indeed": ".indeed.com",
        "linkedin": ".linkedin.com",
        "deakin_talent": "talent.deakin.edu.au",
    }
    default_domain = domain_override or _DOMAIN.get(site, "")
    out = []
    for c in cookies:
        entry: dict[str, Any] = {
            "name": c["name"],
            "value": c["value"],
            "domain": c.get("domain") or default_domain,
            "path": c.get("path") or "/",
        }
        if c.get("secure"):
            entry["secure"] = True
        out.append(entry)
    return out


def has_cookies(site: str) -> bool:
    return bool(get_cookies(site))


def status() -> dict[str, bool]:
    return {site: has_cookies(site) for site in VALID_SITES}


# ---------------------------------------------------------------------------
# Keyring persistence
# ---------------------------------------------------------------------------

def _persist_to_keyring(site: str, cookies: list[dict[str, Any]]) -> None:
    s = get_settings()
    by_name = {c["name"]: c["value"] for c in cookies}
    try:
        if site == "linkedin":
            li_at = by_name.get("li_at")
            jsessionid = by_name.get("JSESSIONID")
            if li_at:
                keyring.set_password(s.keychain_service, s.linkedin_li_at_key, li_at)
            if jsessionid:
                keyring.set_password(s.keychain_service, s.linkedin_jsessionid_key, jsessionid)
        elif site == "deakin_talent":
            session = by_name.get("_shibsession_") or by_name.get("deakin_talent_session")
            if not session:
                # pick first cookie that looks like a session
                session = next((v for k, v in by_name.items() if "session" in k.lower()), None)
            if session:
                keyring.set_password(s.keychain_service, s.deakin_cookie_key, session)
    except Exception as exc:
        log.warning("cookie_store.keyring_persist_failed", site=site, error=str(exc))


def _load_from_keyring(site: str) -> None:
    s = get_settings()
    try:
        if site == "linkedin":
            li_at = keyring.get_password(s.keychain_service, s.linkedin_li_at_key)
            if li_at:
                cookies: list[dict[str, Any]] = [{"name": "li_at", "value": li_at}]
                jsessionid = keyring.get_password(s.keychain_service, s.linkedin_jsessionid_key)
                if jsessionid:
                    cookies.append({"name": "JSESSIONID", "value": jsessionid})
                _store[site] = cookies
        elif site == "deakin_talent":
            val = keyring.get_password(s.keychain_service, s.deakin_cookie_key)
            if val:
                _store[site] = [{"name": "deakin_talent_session", "value": val}]
    except Exception as exc:
        log.debug("cookie_store.keyring_load_failed", site=site, error=str(exc))
