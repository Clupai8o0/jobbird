"""SQLite store: jobs, the owner's yes/no answers, check-ins, Apify spend, and people at companies."""

from __future__ import annotations

import sqlite3
from collections.abc import Collection
from dataclasses import asdict, fields
from datetime import datetime, timezone
from pathlib import Path

from jobbird.linkedin import Job, Person

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    title TEXT, company TEXT, company_url TEXT, location TEXT, posted_at TEXT,
    url TEXT, apply_url TEXT, easy_apply INTEGER, applicants INTEGER,
    salary TEXT, workplace TEXT, employment TEXT, description TEXT,
    company_logo TEXT,
    first_seen TEXT,
    score INTEGER,
    reason TEXT,
    status TEXT DEFAULT 'new'
);
CREATE TABLE IF NOT EXISTS people (
    id TEXT,
    name TEXT, headline TEXT, url TEXT, location TEXT, company_url TEXT,
    fetched_at TEXT,
    PRIMARY KEY (id, company_url)
);
CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id TEXT, verdict TEXT, reason TEXT, wildcard INTEGER DEFAULT 0,
    learned INTEGER DEFAULT 0,
    at TEXT
);
CREATE TABLE IF NOT EXISTS checkins (
    rule TEXT PRIMARY KEY,
    question TEXT, answer TEXT, at TEXT
);
CREATE TABLE IF NOT EXISTS spend (
    at TEXT, actor TEXT, purpose TEXT, items INTEGER, usd REAL
);
"""

JOB_FIELDS = [f.name for f in fields(Job)]
PERSON_FIELDS = [f.name for f in fields(Person)]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Store:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        if "company_logo" not in {r["name"] for r in self.db.execute("PRAGMA table_info(jobs)")}:
            self.db.execute("ALTER TABLE jobs ADD COLUMN company_logo TEXT")

    def close(self) -> None:
        self.db.close()

    def upsert_jobs(self, jobs: list[Job]) -> int:
        """Insert new jobs and refresh known ones. Returns how many were new."""
        new = 0
        for job in jobs:
            row = asdict(job)
            exists = self.db.execute("SELECT 1 FROM jobs WHERE id = ?", (job.id,)).fetchone()
            if exists:
                # Keep the stored value when a refresh comes back without it.
                sets = ", ".join(f"{k} = COALESCE(NULLIF(:{k}, ''), {k})" for k in JOB_FIELDS if k != "id")
                self.db.execute(f"UPDATE jobs SET {sets} WHERE id = :id", row)
            else:
                cols = JOB_FIELDS + ["first_seen"]
                self.db.execute(
                    f"INSERT INTO jobs ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})",
                    {**row, "first_seen": _now()},
                )
                new += 1
        self.db.commit()
        return new

    def unscored(self) -> list[sqlite3.Row]:
        return self.db.execute("SELECT * FROM jobs WHERE score IS NULL").fetchall()

    def set_score(self, job_id: str, score: int, reason: str) -> None:
        self.db.execute("UPDATE jobs SET score = ?, reason = ? WHERE id = ?", (score, reason, job_id))
        self.db.commit()

    def clear_scores(self, job_ids: Collection[str]) -> None:
        """Mark jobs unranked so the next ``rank`` scores them again."""
        self.db.executemany("UPDATE jobs SET score = NULL, reason = NULL WHERE id = ?", [(i,) for i in job_ids])
        self.db.commit()

    def top(self, limit: int = 20, min_score: int = 0, status: str = "") -> list[sqlite3.Row]:
        return self.db.execute(
            "SELECT * FROM jobs WHERE (? <= 0 OR score >= ?) AND (? = '' OR status = ?) "
            "ORDER BY score IS NULL, score DESC, posted_at DESC LIMIT ?",
            (min_score, min_score, status, status, limit),
        ).fetchall()

    # The owner's answers -------------------------------------------------

    def next_undecided(
        self, exclude: Collection[str] = (), low: int = 0, high: int = 100, shuffle: bool = False
    ) -> sqlite3.Row | None:
        """Best (or, with ``shuffle``, a random) ranked job the owner hasn't answered, scored low..high."""
        marks = ", ".join("?" * len(exclude))
        sql = (
            "SELECT * FROM jobs WHERE status = 'new' AND score BETWEEN ? AND ?"
            + (f" AND id NOT IN ({marks})" if exclude else "")
            + (" ORDER BY RANDOM()" if shuffle else " ORDER BY score DESC, posted_at DESC")
            + " LIMIT 1"
        )
        return self.db.execute(sql, (low, high, *exclude)).fetchone()

    def undecided_since(self, since: str) -> list[sqlite3.Row]:
        return self.db.execute("SELECT * FROM jobs WHERE status = 'new' AND first_seen >= ?", (since,)).fetchall()

    def decide(self, job_id: str, verdict: str, reason: str = "", wildcard: bool = False) -> None:
        if verdict not in ("yes", "no"):
            raise ValueError(f"verdict must be yes or no, not {verdict!r}")
        self.db.execute(
            "INSERT INTO decisions (job_id, verdict, reason, wildcard, at) VALUES (?, ?, ?, ?, ?)",
            (job_id, verdict, reason, int(wildcard), _now()),
        )
        self.db.execute("UPDATE jobs SET status = ? WHERE id = ?", (verdict, job_id))
        self.db.commit()

    def undo_last(self) -> sqlite3.Row | None:
        """Take back the newest answer if it isn't learned yet, so its job waits again. Returns the answer taken back."""
        row = self.db.execute("SELECT id, job_id, wildcard, learned FROM decisions ORDER BY id DESC LIMIT 1").fetchone()
        if not row or row["learned"]:
            return None
        self.db.execute("DELETE FROM decisions WHERE id = ?", (row["id"],))
        self.db.execute("UPDATE jobs SET status = 'new' WHERE id = ?", (row["job_id"],))
        self.db.commit()
        return row

    def waiting(self, min_score: int) -> int:
        """Ranked jobs scored ``min_score`` or more that the owner hasn't answered."""
        return self.db.execute("SELECT COUNT(*) FROM jobs WHERE status = 'new' AND score >= ?", (min_score,)).fetchone()[0]

    def recent(self, verdict: str, limit: int = 10) -> list[sqlite3.Row]:
        """Jobs most recently answered ``verdict``, newest first."""
        return self.db.execute(
            "SELECT j.* FROM jobs j JOIN decisions d ON d.job_id = j.id WHERE d.verdict = ? AND j.status = ? "
            "GROUP BY j.id ORDER BY MAX(d.id) DESC LIMIT ?",
            (verdict, verdict, limit),
        ).fetchall()

    def decision_count(self) -> int:
        return self.db.execute("SELECT COUNT(*) FROM decisions").fetchone()[0]

    def unlearned(self) -> list[sqlite3.Row]:
        """Answers jobbird hasn't folded into the "what I want" note yet, with their job."""
        return self.db.execute(
            "SELECT d.id, d.verdict, d.reason, d.wildcard, j.title, j.company, j.location, j.description "
            "FROM decisions d JOIN jobs j ON j.id = d.job_id WHERE d.learned = 0 ORDER BY d.id"
        ).fetchall()

    def mark_learned(self, decision_ids: Collection[int]) -> None:
        self.db.executemany("UPDATE decisions SET learned = 1 WHERE id = ?", [(i,) for i in decision_ids])
        self.db.commit()

    def save_checkin(self, rule: str, question: str, answer: str) -> None:
        self.db.execute(
            "INSERT OR REPLACE INTO checkins (rule, question, answer, at) VALUES (?, ?, ?, ?)",
            (rule, question, answer, _now()),
        )
        self.db.commit()

    def checkins(self, answer: str) -> list[sqlite3.Row]:
        return self.db.execute("SELECT rule, question FROM checkins WHERE answer = ? ORDER BY at", (answer,)).fetchall()

    def checkin_rules(self, answer: str = "") -> list[str]:
        """Rules from past check-ins, all of them or only those answered ``answer``."""
        rows = self.db.execute("SELECT rule FROM checkins WHERE ? = '' OR answer = ?", (answer, answer)).fetchall()
        return [r["rule"] for r in rows]

    # Apify spend ---------------------------------------------------------

    def log_spend(self, actor: str, purpose: str, items: int, usd: float) -> int:
        """Add a spend row and return its id, so a reservation can be settled with ``settle_spend``."""
        cur = self.db.execute(
            "INSERT INTO spend (at, actor, purpose, items, usd) VALUES (?, ?, ?, ?, ?)",
            (_now(), actor, purpose, items, usd),
        )
        self.db.commit()
        return cur.lastrowid

    def drop_spend(self, row_id: int) -> None:
        self.db.execute("DELETE FROM spend WHERE rowid = ?", (row_id,))
        self.db.commit()

    def settle_spend(self, row_id: int, items: int, usd: float) -> None:
        self.db.execute("UPDATE spend SET items = ?, usd = ? WHERE rowid = ?", (items, usd, row_id))
        self.db.commit()

    def spent_since(self, since: str) -> float:
        return self.db.execute("SELECT COALESCE(SUM(usd), 0) FROM spend WHERE at >= ?", (since,)).fetchone()[0]

    def spend_by_purpose(self, since: str) -> list[sqlite3.Row]:
        return self.db.execute(
            "SELECT purpose, COUNT(*) AS runs, SUM(items) AS items, SUM(usd) AS usd FROM spend "
            "WHERE at >= ? GROUP BY purpose ORDER BY usd DESC",
            (since,),
        ).fetchall()

    def get(self, job_id: str) -> sqlite3.Row | None:
        return self.db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()

    def save_people(self, people: list[Person]) -> None:
        cols = PERSON_FIELDS + ["fetched_at"]
        for person in people:
            self.db.execute(
                f"INSERT OR REPLACE INTO people ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})",
                {**asdict(person), "fetched_at": _now()},
            )
        self.db.commit()

    def people_at(self, company_url: str) -> list[sqlite3.Row]:
        return self.db.execute("SELECT * FROM people WHERE company_url = ?", (company_url,)).fetchall()
