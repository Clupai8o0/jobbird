"""Application tracker — the job-pipeline manager.

Where :mod:`jobbird.store` caches *finished briefs* (discovery output), this
module owns the user's *application pipeline*: the roles they've decided to
act on, moving through ``saved → applied → interview → offer`` (or
``rejected``/``withdrawn``).

Ported in spirit from career-ops' tracker + pipeline-integrity modes. Unlike
the rest of jobbird, this is genuinely mutable state, so it gets its own JSON
database at ``data/tracker.json`` rather than being a cache of a vault file.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import structlog

from jobbird.config import Settings, get_settings
from jobbird.models import (
    OPEN_STATUSES,
    STATUS_ORDER,
    Application,
    ApplicationStatus,
    JobPosting,
    StatusChange,
)

log = structlog.get_logger(__name__)

_TRACKER_NAME = "tracker.json"


# ── Paths & raw I/O ────────────────────────────────────────────────────────────

def tracker_path(settings: Settings | None = None) -> Path:
    return (settings or get_settings()).data_dir / _TRACKER_NAME


def _load_raw(settings: Settings) -> list[dict]:
    path = tracker_path(settings)
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text())
    except json.JSONDecodeError as exc:
        log.warning("tracker.load_corrupt", path=str(path), error=str(exc))
        return []
    return data if isinstance(data, list) else []


def load_applications(*, settings: Settings | None = None) -> list[Application]:
    """All tracked applications. Records that fail validation are skipped, not fatal."""
    s = settings or get_settings()
    apps: list[Application] = []
    for raw in _load_raw(s):
        try:
            apps.append(Application.model_validate(raw))
        except Exception as exc:  # noqa: BLE001 — one bad row shouldn't blank the tracker
            log.warning("tracker.skip_bad_record", error=str(exc))
    return sorted(apps, key=lambda a: a.created_at, reverse=True)


def save_applications(
    apps: list[Application], *, settings: Settings | None = None
) -> Path:
    s = settings or get_settings()
    path = tracker_path(s)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = [a.model_dump(mode="json") for a in apps]
    path.write_text(json.dumps(payload, indent=2))
    return path


# ── CRUD ───────────────────────────────────────────────────────────────────────

def get_application(
    app_id: str, *, settings: Settings | None = None
) -> Application | None:
    for app in load_applications(settings=settings):
        if app.id == app_id:
            return app
    return None


def add_application(
    job: JobPosting,
    *,
    status: ApplicationStatus = ApplicationStatus.saved,
    settings: Settings | None = None,
) -> tuple[Application, bool]:
    """Track a job. Idempotent — re-tracking a role returns the existing entry.

    Returns ``(application, created)`` where ``created`` is False if the role
    was already in the pipeline.
    """
    s = settings or get_settings()
    apps = load_applications(settings=s)
    new = Application.from_job(job, status=status)
    for existing in apps:
        if existing.dedup_key() == new.dedup_key():
            return existing, False
    apps.append(new)
    save_applications(apps, settings=s)
    log.info("tracker.added", id=new.id, company=new.company, title=new.title)
    return new, True


def update_application(
    app_id: str,
    *,
    status: ApplicationStatus | None = None,
    notes: str | None = None,
    note: str = "",
    settings: Settings | None = None,
) -> Application | None:
    """Update an application's status and/or notes. Returns None if not found.

    A status change appends a :class:`StatusChange` to the history; ``note`` is
    attached to that history entry.
    """
    s = settings or get_settings()
    apps = load_applications(settings=s)
    found = next((a for a in apps if a.id == app_id), None)
    if found is None:
        return None

    now = datetime.now(timezone.utc)
    changed = False
    if status is not None and status != found.status:
        found.status = status
        found.history.append(StatusChange(status=status, at=now, note=note))
        changed = True
    if notes is not None and notes != found.notes:
        found.notes = notes
        changed = True
    if changed:
        found.updated_at = now
        save_applications(apps, settings=s)
        log.info("tracker.updated", id=found.id, status=found.status.value)
    return found


def delete_application(app_id: str, *, settings: Settings | None = None) -> bool:
    s = settings or get_settings()
    apps = load_applications(settings=s)
    remaining = [a for a in apps if a.id != app_id]
    if len(remaining) == len(apps):
        return False
    save_applications(remaining, settings=s)
    log.info("tracker.deleted", id=app_id)
    return True


# ── Pipeline health ────────────────────────────────────────────────────────────

def pipeline_counts(apps: list[Application]) -> dict[str, int]:
    """Count of applications per status, plus ``open`` and ``total`` rollups."""
    counts = {st.value: 0 for st in ApplicationStatus}
    for app in apps:
        counts[app.status.value] += 1
    counts["open"] = sum(1 for a in apps if a.status in OPEN_STATUSES)
    counts["total"] = len(apps)
    return counts


def _merge(a: Application, b: Application) -> Application:
    """Merge two records for the same role — most-advanced status wins."""
    keep_status = max((a.status, b.status), key=STATUS_ORDER.index)
    history = sorted([*a.history, *b.history], key=lambda h: h.at)
    notes = "\n".join(n for n in (a.notes.strip(), b.notes.strip()) if n)
    return a.model_copy(
        update={
            "status": keep_status,
            "created_at": min(a.created_at, b.created_at),
            "updated_at": max(a.updated_at, b.updated_at),
            "history": history,
            "notes": notes,
            "score": max(a.score, b.score),
        }
    )


def integrity_check(
    *, settings: Settings | None = None, apply: bool = True
) -> dict[str, int]:
    """Deduplicate, normalize statuses, and drop unrepairable records.

    Career-ops' pipeline-integrity mode, in one pass:

    - duplicate roles (same company+title) are merged, most-advanced status wins
    - records with an unknown status are normalized to ``saved``
    - records that still won't parse are dropped

    With ``apply=True`` the cleaned pipeline is written back. Returns a report.
    """
    s = settings or get_settings()
    raw = _load_raw(s)
    valid_statuses = {st.value for st in ApplicationStatus}

    repaired: list[Application] = []
    normalized = skipped = 0
    for rec in raw:
        try:
            repaired.append(Application.model_validate(rec))
            continue
        except Exception:  # noqa: BLE001 — fall through to a repair attempt
            pass
        rec = dict(rec)
        if rec.get("status") not in valid_statuses:
            rec["status"] = ApplicationStatus.saved.value
            normalized += 1
        try:
            repaired.append(Application.model_validate(rec))
        except Exception as exc:  # noqa: BLE001 — genuinely unrepairable
            skipped += 1
            log.warning("tracker.integrity.unrepairable", error=str(exc))

    by_key: dict[str, Application] = {}
    merged = 0
    for app in repaired:
        key = app.dedup_key()
        if key in by_key:
            by_key[key] = _merge(by_key[key], app)
            merged += 1
        else:
            by_key[key] = app
    deduped = sorted(by_key.values(), key=lambda a: a.created_at, reverse=True)

    report = {
        "total_before": len(raw),
        "total_after": len(deduped),
        "duplicates_merged": merged,
        "statuses_normalized": normalized,
        "unrepairable_skipped": skipped,
    }
    if apply and (merged or normalized or skipped):
        save_applications(deduped, settings=s)
        log.info("tracker.integrity.applied", **report)
    return report
