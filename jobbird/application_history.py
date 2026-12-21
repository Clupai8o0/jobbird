"""Import existing application notes as attributed records, never as verified receipts."""

import hashlib
import re
from pathlib import Path

from jobbird.applications import Ledger
from jobbird.store import _now

SCHEMA = """
CREATE TABLE IF NOT EXISTS application_history (
    id INTEGER PRIMARY KEY, source TEXT NOT NULL, sha256 TEXT NOT NULL, title TEXT NOT NULL,
    reported_status TEXT NOT NULL, status_quote TEXT NOT NULL, content TEXT NOT NULL, imported_at TEXT NOT NULL,
    UNIQUE(source, sha256)
);
CREATE TABLE IF NOT EXISTS application_history_heads (
    source TEXT PRIMARY KEY, record_id INTEGER NOT NULL REFERENCES application_history(id)
);
INSERT OR IGNORE INTO application_history_heads SELECT source, MAX(id) FROM application_history GROUP BY source;
"""


def redact(text):
    lines, private, awaiting_value = [], False, False
    for line in text.splitlines():
        plain = re.sub(r"^[\s#>+\-]+", "", line).replace("*", "").replace("`", "")
        plain = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", plain).replace("_", " ").strip()
        label, separator, value = plain.partition(":")
        if not separator:
            label, separator, value = plain.partition("=")
        label = label.strip()
        credential = re.fullmatch(
            r"(?i)(?:(?:api|access|refresh|client|db|user|account|login|auth)\s+)*"
            r"(?:passwords?|passwd|pass|pwd|pw|passcode|passphrase|credentials?|keys?|tokens?|secrets?|cookies?|authorization|bearer|pin)", label)
        if not credential and re.match(r"(?i)^Bearer\s+\S+", plain):
            credential, value = True, plain
        if credential:
            private = True
            awaiting_value = not value.strip()
            lines.append("[credential note omitted]")
        elif private and line.strip():
            awaiting_value = False
            continue
        elif private and awaiting_value:
            lines.append("")
        else:
            private = False
            lines.append(line)
    return "\n".join(lines)


def initialize(ledger):
    ledger.db.executescript(SCHEMA)
    # Migrate notes imported by an older build, retaining the original source digest and status.
    with ledger.db:
        for row in ledger.db.execute("SELECT id,title,status_quote,content FROM application_history").fetchall():
            safe = tuple(redact(row[key]) for key in ("title", "status_quote", "content"))
            if safe != (row["title"], row["status_quote"], row["content"]):
                ledger.db.execute("UPDATE application_history SET title=?,status_quote=?,content=? WHERE id=?", (*safe, row["id"]))


def classify(text):
    match = re.search(r"(?im)^- Status:\s*(.+)$", text)
    quote = match[1] if match else ""
    # Only the explicit status line is classified; 'not submitted' always wins.
    if re.match(r"(?i)(NOT\b|CLOSED\b)", quote):
        return "not_submitted", quote
    if re.match(r"(?i)(SUBMITTED by the owner\b|owner says sent\b)", quote):
        return "owner_reported_submission", quote
    return "unknown", quote


def import_notes(db_path, folder):
    """Read only Markdown notes, preserve revisions and return counts. No LLM or paid calls."""
    folder = Path(folder).resolve()
    if not folder.is_dir():
        raise ValueError("Application notes directory does not exist.")
    paths = sorted(folder.rglob("*.md"))
    if len(paths) > 500:
        raise ValueError("Import at most 500 application notes at a time.")
    added = 0
    with Ledger(db_path) as ledger:
        initialize(ledger)
        with ledger.db:
            for path in paths:
                if path.is_symlink() or not path.resolve().is_relative_to(folder) or path.stat().st_size > 100_000:
                    continue
                content = path.read_text()
                status, quote = classify(content)
                safe_content = redact(content)
                title = safe_content.splitlines()[0].lstrip("# ") if safe_content else path.stem
                digest = hashlib.sha256(content.encode()).hexdigest()
                added += ledger.db.execute(
                    "INSERT OR IGNORE INTO application_history(source,sha256,title,reported_status,status_quote,content,imported_at) "
                    "VALUES(?,?,?,?,?,?,?)", (str(path), digest, title,
                                              status, redact(quote), safe_content, _now())).rowcount
                record = ledger.db.execute("SELECT id FROM application_history WHERE source=? AND sha256=?",
                                           (str(path), digest)).fetchone()
                # Re-read originals through the latest redactor so earlier over-redaction can be repaired safely.
                ledger.db.execute("UPDATE application_history SET title=?,status_quote=?,content=? WHERE id=?",
                                  (title, redact(quote), safe_content, record["id"]))
                # A reverted source revision becomes the current record even though its hash already exists.
                ledger.db.execute("INSERT OR REPLACE INTO application_history_heads(source,record_id) VALUES(?,?)",
                                  (str(path), record["id"]))
    return {"imported": added, "scanned": len(paths)}


def history(db_path):
    with Ledger(db_path) as ledger:
        initialize(ledger)
        return [{**dict(row), "content": redact(row["content"]), "independently_verified": False} for row in ledger.db.execute(
            "SELECT h.* FROM application_history h JOIN application_history_heads heads ON heads.record_id=h.id "
            "ORDER BY h.id DESC LIMIT 500")]
