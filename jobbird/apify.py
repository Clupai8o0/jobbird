"""Minimal Apify client: start an actor run, wait for it, read its dataset."""

from __future__ import annotations

import time

import httpx

API = "https://api.apify.com/v2"
WAIT = 60  # seconds per long-poll; Apify allows up to 60
TERMINAL = {"SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"}


class ApifyError(RuntimeError):
    """``started`` is False when Apify refused the run before it began, so nothing was billed."""

    def __init__(self, message: str, status: int | None = None, started: bool = True) -> None:
        super().__init__(message)
        self.status = status
        self.started = started


def _call(method: str, path: str, token: str, **kwargs) -> dict | list:
    try:
        resp = httpx.request(
            method, f"{API}{path}", headers={"Authorization": f"Bearer {token}"}, timeout=WAIT + 30, **kwargs
        )
    except httpx.HTTPError as exc:
        raise ApifyError(f"Apify request failed: {type(exc).__name__}: {exc}") from exc
    if resp.status_code >= 400:
        raise ApifyError(f"Apify {path} failed ({resp.status_code}): {resp.text[:300]}", resp.status_code)
    try:
        return resp.json()
    except ValueError as exc:
        raise ApifyError(f"Apify {path} returned non-JSON: {resp.text[:300]}") from exc


def run_actor(actor: str, run_input: dict, token: str, *, max_wait: float = 1800) -> list[dict]:
    """Run ``actor`` (e.g. ``harvestapi/linkedin-job-search``) and return its dataset items.

    Uses start + poll rather than the run-sync endpoint, which drops the connection at 300 s
    while the run keeps going (and billing).
    """
    if not token:
        raise ApifyError("APIFY_TOKEN is not set. Add it to .env (console.apify.com > Settings > API).", started=False)
    try:
        run = _call("POST", f"/acts/{actor.replace('/', '~')}/runs", token, json=run_input, params={"waitForFinish": WAIT})
    except ApifyError as exc:
        # A 4xx means Apify refused to start it (no credit, permissions): no run, no charge.
        # A network error or 5xx might have started one, so that still counts.
        exc.started = not (exc.status and 400 <= exc.status < 500)
        raise
    run = run["data"]
    deadline = time.monotonic() + max_wait
    try:
        while run["status"] not in TERMINAL:
            if time.monotonic() > deadline:
                raise ApifyError(f"{actor} still {run['status']} after {max_wait:.0f}s; aborted run {run['id']}")
            run = _call("GET", f"/actor-runs/{run['id']}", token, params={"waitForFinish": WAIT})["data"]
    except ApifyError:
        # Stop it so it doesn't keep billing after we give up on it.
        try:
            _call("POST", f"/actor-runs/{run['id']}/abort", token)
        except ApifyError:
            pass
        raise
    if run["status"] != "SUCCEEDED":
        raise ApifyError(f"{actor} run {run['id']} ended {run['status']}")
    items = _call("GET", f"/datasets/{run['defaultDatasetId']}/items", token, params={"clean": "true"})
    if not isinstance(items, list):
        raise ApifyError(f"{actor} returned {type(items).__name__}, expected a list")
    return items
