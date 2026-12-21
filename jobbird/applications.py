"""Durable application ledger and leased preparation queue. No browser or submission actions."""

from __future__ import annotations

import json
import hashlib
import time
import uuid

from jobbird.store import Store, _now

SCHEMA = """
CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY, job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
    status TEXT NOT NULL, packet TEXT NOT NULL DEFAULT '{}', artifacts TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS application_messages (
    id INTEGER PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
    role TEXT NOT NULL, content TEXT NOT NULL, request_id TEXT, at TEXT NOT NULL,
    UNIQUE(application_id, request_id)
);
CREATE TABLE IF NOT EXISTS application_events (
    id INTEGER PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
    kind TEXT NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS application_runs (
    id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
    state TEXT NOT NULL, token TEXT, lease_until REAL, attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'prepare', payload TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS application_active_run ON application_runs(application_id)
    WHERE state IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS application_event_order ON application_events(application_id, id);
"""
LEASE_SECONDS = 120
MAX_ATTEMPTS = 3


class Conflict(ValueError):
    pass


class Missing(ValueError):
    pass


class Ledger(Store):
    def __init__(self, path):
        super().__init__(path)
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.execute("PRAGMA busy_timeout = 10000")
        self.db.executescript(SCHEMA)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _event(self, app_id, kind, data):
        self.db.execute("INSERT INTO application_events(application_id,kind,data,at) VALUES(?,?,?,?)",
                        (app_id, kind, json.dumps(data), _now()))

    def _queue(self, app_id):
        self.db.execute("INSERT INTO application_runs(id,application_id,state,created_at,updated_at) VALUES(?,?,'queued',?,?)",
                        (uuid.uuid4().hex, app_id, _now(), _now()))
        self.db.execute("UPDATE applications SET status='queued',updated_at=? WHERE id=?", (_now(), app_id))
        self._event(app_id, "preparation_queued", {})

    def _app(self, app_id):
        row = self.db.execute("SELECT * FROM applications WHERE id=?", (app_id,)).fetchone()
        if row is None:
            raise Missing("No such application.")
        return dict(row)

    def start(self, job_id):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            existing = self.db.execute("SELECT id FROM applications WHERE job_id=?", (job_id,)).fetchone()
            if existing:
                return self.detail(existing["id"])
            job = self.get(job_id)
            if job is None:
                raise Missing("No such job.")
            if job["status"] != "yes":
                raise Conflict("Start applications only for jobs you said yes to.")
            app_id = uuid.uuid4().hex
            self.db.execute("INSERT INTO applications(id,job_id,status,created_at,updated_at) VALUES(?,?,'queued',?,?)",
                            (app_id, job_id, _now(), _now()))
            self._event(app_id, "started", {"job_id": job_id})
            self._queue(app_id)
        return self.detail(app_id)

    def detail(self, app_id):
        app = self._app(app_id)
        app["packet"] = json.loads(app["packet"])
        app["artifacts"] = json.loads(app["artifacts"])
        app["review_digest"] = self.digest(app)
        job = self.get(app["job_id"])
        app["job"] = {k: job[k] for k in ("id", "title", "company", "location", "description", "url", "apply_url")}
        app["messages"] = [dict(r) for r in self.db.execute(
            "SELECT id,role,content,at FROM application_messages WHERE application_id=? ORDER BY id", (app_id,))]
        app["events"] = [{**dict(r), "data": json.loads(r["data"])} for r in self.db.execute(
            "SELECT id,kind,data,at FROM application_events WHERE application_id=? ORDER BY id", (app_id,))]
        app["runs"] = [dict(r) for r in self.db.execute(
            "SELECT id,kind,state,attempts,error,created_at,updated_at FROM application_runs WHERE application_id=? ORDER BY rowid", (app_id,))]
        return app

    @staticmethod
    def digest(app):
        return hashlib.sha256(json.dumps({"packet": app["packet"], "artifacts": app["artifacts"]},
                                         sort_keys=True).encode()).hexdigest()

    def queue_fill(self, app_id, digest, resume_label, target_url=""):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            app = self.detail(app_id)
            recover_fill = app["status"] == "failed" and app["runs"] and app["runs"][-1]["kind"] == "fill"
            if (app["status"] != "ready_for_review" and not recover_fill) or app["review_digest"] != digest:
                raise Conflict("Review the current complete packet before requesting fill.")
            if self.get(app["job_id"])["status"] != "yes":
                raise Conflict("This job is no longer accepted; filling is disabled.")
            if not app["packet"].get("answers") and not resume_label:
                raise Conflict("There are no answers or CV upload selected to fill.")
            if resume_label and "pdf" not in app["artifacts"]:
                raise Conflict("A PDF CV is required for uploading.")
            from jobbird.application_browser import origin
            expected = app["job"].get("apply_url") or app["job"]["url"]
            target_url = target_url or expected
            try:
                if origin(target_url) != origin(expected):
                    raise ValueError()
            except ValueError as exc:
                raise Conflict("The owner-confirmed form URL must be on the employer's stored HTTPS origin.") from exc
            self._queue(app_id)
            payload = {"review_digest": digest, "resume_label": resume_label, "target_url": target_url}
            self.db.execute("UPDATE application_runs SET kind='fill',payload=? WHERE application_id=? AND state='queued'",
                            (json.dumps(payload), app_id))
            self._event(app_id, "fill_approved", payload)
        return self.detail(app_id)

    def list(self, status=None):
        return [dict(r) for r in self.db.execute(
            "SELECT a.id,a.job_id,a.status,a.created_at,a.updated_at,j.title,j.company FROM applications a "
            "JOIN jobs j ON j.id=a.job_id WHERE (? IS NULL OR a.status=?) ORDER BY a.updated_at DESC LIMIT 200",
            (status, status))]

    def message(self, app_id, content, request_id):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            app = self._app(app_id)
            old = self.db.execute("SELECT content FROM application_messages WHERE application_id=? AND request_id=?",
                                  (app_id, request_id)).fetchone()
            if old:
                if old["content"] != content:
                    raise Conflict("Request id was already used for different text.")
                return self.detail(app_id)
            self._idle(app)
            self.db.execute("INSERT INTO application_messages(application_id,role,content,request_id,at) VALUES(?,'user',?,?,?)",
                            (app_id, content, request_id, _now()))
            self._event(app_id, "owner_replied", {"request_id": request_id})
            self._queue(app_id)
        return self.detail(app_id)

    def _idle(self, app):
        if app["status"] in {"queued", "preparing", "submitted"}:
            raise Conflict("Application is already queued, preparing or submitted.")

    def retry(self, app_id):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            app = self._app(app_id)
            if app["status"] != "failed":
                raise Conflict("Only failed preparation can be retried.")
            previous = self.db.execute("SELECT kind FROM application_runs WHERE application_id=? ORDER BY rowid DESC LIMIT 1", (app_id,)).fetchone()
            if previous and previous["kind"] == "fill":
                raise Conflict("Inspect the browser and re-approve filling; preparation does not need to run again.")
            self._queue(app_id)
        return self.detail(app_id)

    def claim(self):
        now = time.time()
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            # One preparation at a time, including across worker processes.
            if self.db.execute("SELECT 1 FROM application_runs WHERE state='running' AND lease_until>?", (now,)).fetchone():
                return None
            for row in self.db.execute("SELECT * FROM application_runs WHERE state='running' AND lease_until<=?", (now,)).fetchall():
                # A browser action may have happened before a crash. Never replay it automatically.
                state = "failed" if row["kind"] == "fill" or row["attempts"] >= MAX_ATTEMPTS else "queued"
                self.db.execute("UPDATE application_runs SET state=?,error='Worker lease expired',updated_at=? WHERE id=?",
                                (state, _now(), row["id"]))
                self.db.execute("UPDATE applications SET status=?,updated_at=? WHERE id=?", (state, _now(), row["application_id"]))
                self._event(row["application_id"], "lease_expired", {"run_id": row["id"], "state": state})
            row = self.db.execute("SELECT * FROM application_runs WHERE state='queued' ORDER BY rowid LIMIT 1").fetchone()
            if row is None:
                return None
            token = uuid.uuid4().hex
            self.db.execute("UPDATE application_runs SET state='running',token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=?",
                            (token, now + LEASE_SECONDS, _now(), row["id"]))
            self.db.execute("UPDATE applications SET status='preparing',updated_at=? WHERE id=?", (_now(), row["application_id"]))
            self._event(row["application_id"], "preparation_started", {"run_id": row["id"]})
            return {**dict(row), "token": token}

    def heartbeat(self, run):
        with self.db:
            return self.db.execute("UPDATE application_runs SET lease_until=? WHERE id=? AND token=? AND state='running' AND lease_until>?",
                                   (time.time() + LEASE_SECONDS, run["id"], run["token"], time.time())).rowcount == 1

    def checkpoint_cv(self, run, artifacts):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            active = self.db.execute("SELECT 1 FROM application_runs WHERE id=? AND token=? AND state='running' AND lease_until>?",
                                     (run["id"], run["token"], time.time())).fetchone()
            if not active:
                return False
            self.db.execute("UPDATE applications SET artifacts=? WHERE id=?", (json.dumps(artifacts), run["application_id"]))
            self._event(run["application_id"], "cv_saved", {"run_id": run["id"]})
        return True

    def finish(self, run, packet, artifacts, error=None):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            updated = self.db.execute("UPDATE application_runs SET state=?,error=?,updated_at=? WHERE id=? AND token=? "
                                      "AND state='running' AND lease_until>?",
                                      ("failed" if error else "done", error, _now(), run["id"], run["token"], time.time())).rowcount
            if not updated:
                return False
            app_id = run["application_id"]
            if error:
                self.db.execute("UPDATE applications SET status='failed',updated_at=? WHERE id=?", (_now(), app_id))
                self._event(app_id, "preparation_failed", {"run_id": run["id"], "error": error})
            else:
                status = "needs_input" if packet["questions"] else "ready_for_review"
                self.db.execute("UPDATE applications SET status=?,packet=?,artifacts=?,updated_at=? WHERE id=?",
                                (status, json.dumps(packet), json.dumps(artifacts), _now(), app_id))
                self.db.execute("INSERT INTO application_messages(application_id,role,content,at) VALUES(?,'assistant',?,?)",
                                (app_id, packet["message"], _now()))
                self._event(app_id, "prepared", {"run_id": run["id"], "status": status})
        return True

    def confirm(self, app_id, kind, reference, occurred_at):
        if kind not in {"owner_confirmation", "receipt_reference"} or not reference.strip():
            raise ValueError("Submission requires an owner confirmation or receipt reference.")
        data = {"kind": kind, "reference": reference, "occurred_at": occurred_at,
                "reported_by": "owner", "independently_verified": False}
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            app = self._app(app_id)
            if app["status"] in {"queued", "preparing"}:
                raise Conflict("Wait until preparation stops before recording submission.")
            if app["status"] == "submitted":
                return self.detail(app_id)
            self.db.execute("UPDATE applications SET status='submitted',updated_at=? WHERE id=?", (_now(), app_id))
            self._event(app_id, "submission_confirmed", data)
        return self.detail(app_id)
