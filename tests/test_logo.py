"""Company logo links from Apify, through storage to the local page."""

import sqlite3
from contextlib import closing

import pytest

from jobbird import linkedin, server
from jobbird.store import Store
from tests.test_core import JOB_ITEM
from tests.test_server import add_jobs, cfg, client

LOGO = "https://media.licdn.com/dms/image/company-logo?e=123&v=beta&t=signed"
NEW_LOGO = "https://media.licdn.com/dms/image/company-logo?e=456&v=beta&t=refreshed"
BAD_LOGOS = [
    "http://media.licdn.com/logo.png",
    "javascript:alert(1)",
    "https://example.com/logo.png",
    "https://media.licdn.com.evil.example/logo.png",
    "https://evillicdn.com/logo.png",
    "https://media.licdn.com@evil.example/logo.png",
    "//media.licdn.com/logo.png",
    "https://[broken/logo.png",
    "https://media.licdn.com:bad/logo.png",
    "https://media.licdn.com:99999/logo.png",
    "https://evil.example\\@media.licdn.com/logo.png",
    123,
    {"url": LOGO},
    None,
]


def test_parse_company_logo_prefers_logo():
    company = {**JOB_ITEM["company"], "logo": LOGO, "logos": [{"url": NEW_LOGO, "width": 800}]}
    job = linkedin.parse_job({**JOB_ITEM, "company": company})
    assert job.company_logo == LOGO


@pytest.mark.parametrize("primary", [
    None, "http://media.licdn.com/old.png", 123,
    "https://media.licdn.com:bad/logo.png", "https://media.licdn.com:99999/logo.png",
])
def test_parse_company_logos_uses_largest_width(primary):
    company = {**JOB_ITEM["company"], "logo": primary, "logos": [
        {"url": LOGO, "width": 100, "height": 1000},
        {"url": NEW_LOGO, "width": 800, "height": 200},
        {"url": LOGO, "width": 200, "height": 200},
    ]}
    assert linkedin.parse_job({**JOB_ITEM, "company": company}).company_logo == NEW_LOGO


def test_parse_company_logos_without_width_uses_first_url():
    company = {**JOB_ITEM["company"], "logos": [{}, {"url": LOGO}, {"url": NEW_LOGO}]}
    assert linkedin.parse_job({**JOB_ITEM, "company": company}).company_logo == LOGO


def test_parse_missing_company_logo():
    assert linkedin.parse_job(JOB_ITEM).company_logo == ""


@pytest.mark.parametrize("logo", BAD_LOGOS)
@pytest.mark.parametrize("field", ["logo", "logos"])
def test_parse_rejects_invalid_company_logo(logo, field):
    value = logo if field == "logo" else [{"url": logo, "width": 100}]
    company = {**JOB_ITEM["company"], field: value}
    assert linkedin.parse_job({**JOB_ITEM, "company": company}).company_logo == ""


def test_only_links_the_page_may_load_are_kept():
    # The page's CSP allows only https://media.licdn.com, so anything else would never show.
    for logo in ("https://licdn.com/logo.png", "https://static.licdn.com/logo.png",
                 "https://media.licdn.com:8443/logo.png", "https://user:pw@media.licdn.com/logo.png"):
        company = {**JOB_ITEM["company"], "logo": logo, "logos": [{"url": LOGO, "width": 100}]}
        assert linkedin.parse_job({**JOB_ITEM, "company": company}).company_logo == LOGO


def test_old_jobs_database_gains_logo_column_without_losing_rows(tmp_path):
    path = tmp_path / "old.db"
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY,
                title TEXT, company TEXT, company_url TEXT, location TEXT, posted_at TEXT,
                url TEXT, apply_url TEXT, easy_apply INTEGER, applicants INTEGER,
                salary TEXT, workplace TEXT, employment TEXT, description TEXT,
                first_seen TEXT, score INTEGER, reason TEXT, status TEXT DEFAULT 'new'
            );
            INSERT INTO jobs (id, title, score, status) VALUES ('old', 'Engineer', 90, 'yes');
        """)

    for _ in range(2):  # reopening must be safe once the migration has run
        with closing(Store(path)) as store:
            columns = {r["name"]: r["type"] for r in store.db.execute("PRAGMA table_info(jobs)")}
            assert columns["company_logo"] == "TEXT"
            row = store.get("old")
            assert (row["title"], row["score"], row["status"], row["company_logo"]) == ("Engineer", 90, "yes", None)


def test_logo_refresh_keeps_blank_and_replaces_nonblank(tmp_path):
    with closing(Store(tmp_path / "jobs.db")) as store:
        for logo, expected in ((LOGO, LOGO), ("", LOGO), (NEW_LOGO, NEW_LOGO)):
            company = {**JOB_ITEM["company"], "logo": logo}
            job = linkedin.parse_job({**JOB_ITEM, "company": company})
            store.upsert_jobs([job])
            assert store.get(job.id)["company_logo"] == expected


def test_api_card_includes_company_logo(cfg):
    company = {**JOB_ITEM["company"], "logo": LOGO}
    with closing(add_jobs(cfg, [(1, 90)], company=company)):
        response = client(cfg).get("/api/next")
    assert response.status_code == 200
    assert response.json()["job"]["company_logo"] == LOGO


@pytest.mark.parametrize("logo", [*BAD_LOGOS, ""])
def test_api_card_rechecks_stored_company_logo(cfg, logo):
    with closing(add_jobs(cfg, [(1, 90)])) as store:
        # Bypass parsing to cover stale or unsafe values already in the database.
        stored = str(logo) if isinstance(logo, dict) else logo
        store.db.execute("UPDATE jobs SET company_logo = ? WHERE id = '1'", (stored,))
        store.db.commit()
        response = client(cfg).get("/api/next")
    assert response.status_code == 200
    assert response.json()["job"]["company_logo"] == ""


def test_page_csp_allows_linkedin_company_logos(cfg, tmp_path, monkeypatch):
    page = tmp_path / "page"
    page.mkdir()
    (page / "index.html").write_text("<!doctype html><title>jobbird</title>")
    monkeypatch.setattr(server, "WEB_DIST", page)
    response = client(cfg).get("/")
    assert response.status_code == 200
    assert response.headers["content-security-policy"] == (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https://media.licdn.com; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    )
