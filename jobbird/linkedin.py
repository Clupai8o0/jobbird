"""LinkedIn data through Apify (harvestapi actors, no cookies, no LinkedIn login).

Two lookups:
* ``search_jobs``: jobs matching the search prefs (harvestapi/linkedin-job-search).
* ``find_people``: people at a company (harvestapi/linkedin-company-employees, short mode).
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlsplit

from jobbird.apify import run_actor
from jobbird.config import PeoplePrefs, SearchPrefs

JOBS_ACTOR = "harvestapi/linkedin-job-search"
PEOPLE_ACTOR = "harvestapi/linkedin-company-employees"
PEOPLE_MODE = "Short ($4 per 1k)"

# Apify store prices (Oct 2026), USD. Estimates: the real charge is on the Apify bill.
JOB_PRICE = 0.001
JOB_RUN_PRICE = 0.001  # per title x location search: the actor bills an "actor-start" for each (first live run, 12 Oct)
PERSON_PRICE = 0.004
PEOPLE_RUN_PRICE = 0.02


def searches(prefs: SearchPrefs) -> int:
    return len(prefs.titles) * len(prefs.locations)


def jobs_cost(items: int, searches: int) -> float:
    return items * JOB_PRICE + searches * JOB_RUN_PRICE


def jobs_max_cost(prefs: SearchPrefs) -> float:
    return jobs_cost(searches(prefs) * prefs.max_items, searches(prefs))


def people_cost(items: int) -> float:
    return items * PERSON_PRICE + PEOPLE_RUN_PRICE


@dataclass
class Job:
    id: str
    title: str
    company: str
    company_url: str
    location: str
    posted_at: str
    url: str
    apply_url: str
    easy_apply: bool
    applicants: int | None
    salary: str
    workplace: str
    employment: str
    description: str
    company_logo: str = ""


@dataclass
class Person:
    id: str
    name: str
    headline: str
    url: str
    location: str
    company_url: str


def jobs_input(prefs: SearchPrefs) -> dict:
    run_input: dict = {
        "jobTitles": prefs.titles,
        "locations": prefs.locations,
        "maxItems": prefs.max_items,
        "postedLimit": prefs.posted_limit,
        "sortBy": "date",
    }
    if prefs.experience_levels:
        run_input["experienceLevel"] = prefs.experience_levels
    if prefs.workplace_types:
        run_input["workplaceType"] = prefs.workplace_types
    if prefs.employment_types:
        run_input["employmentType"] = prefs.employment_types
    if prefs.easy_apply_only:
        run_input["easyApply"] = True
    return run_input


def safe_logo(url: object) -> str:
    """A company logo link the page may load: https on media.licdn.com only, which is all the page's CSP allows."""
    if not isinstance(url, str) or "\\" in url:
        return ""
    try:
        parsed = urlsplit(url)
    except ValueError:
        return ""
    ok = parsed.scheme == "https" and parsed.netloc == "media.licdn.com"
    return url if ok else ""


def parse_job(item: dict) -> Job | None:
    job_id = str(item.get("id") or "")
    title = item.get("title") or ""
    company = item.get("company") or {}
    if not (job_id and title):
        return None
    location = item.get("location") or {}
    apply = item.get("applyMethod") or {}
    url = item.get("linkedinUrl") or f"https://www.linkedin.com/jobs/view/{job_id}/"
    easy_apply_url = item.get("easyApplyUrl")
    company_logo = safe_logo(company.get("logo"))
    if not company_logo:
        logos = company.get("logos")
        logos = [logo for logo in logos if isinstance(logo, dict) and safe_logo(logo.get("url"))] if isinstance(logos, list) else []
        largest = max(logos, key=lambda logo: logo.get("width") if isinstance(logo.get("width"), (int, float)) else 0,
                      default={})
        company_logo = safe_logo(largest.get("url"))
    return Job(
        id=job_id,
        title=title,
        company=company.get("name") or item.get("companyName") or "",
        company_url=company.get("linkedinUrl") or "",
        location=location.get("linkedinText") or (location.get("parsed") or {}).get("text") or "",
        posted_at=item.get("postedDate") or "",
        url=url,
        apply_url=apply.get("companyApplyUrl") or easy_apply_url or url,
        easy_apply=bool(easy_apply_url) or "Onsite" in (apply.get("type") or ""),
        applicants=item.get("applicants"),
        salary=(item.get("salary") or {}).get("text") or "",
        workplace=item.get("workplaceType") or "",
        employment=item.get("employmentType") or "",
        description=item.get("descriptionText") or "",
        company_logo=company_logo,
    )


def search_jobs(prefs: SearchPrefs, token: str) -> tuple[list[Job], int]:
    """(unique jobs, items billed). The same job found by two titles is billed twice."""
    items = run_actor(JOBS_ACTOR, jobs_input(prefs), token)
    jobs: dict[str, Job] = {}
    for item in items:
        job = parse_job(item)
        if job:
            jobs[job.id] = job
    return list(jobs.values()), len(items)


def people_input(company_url: str, prefs: PeoplePrefs, location: str = "") -> dict:
    run_input: dict = {
        "companies": [company_url],
        "maxItems": prefs.max_items,
        "profileScraperMode": PEOPLE_MODE,
    }
    if prefs.titles:
        run_input["jobTitles"] = prefs.titles
    if prefs.same_location and location:
        run_input["locations"] = [location]
    return run_input


def parse_person(item: dict, company_url: str) -> Person | None:
    url = item.get("linkedinUrl") or ""
    if not url:
        return None
    name = " ".join(p for p in (item.get("firstName"), item.get("lastName")) if p)
    location = item.get("location") or {}
    if isinstance(location, dict):
        location = location.get("linkedinText") or ""
    # Short mode has no headline; the current job title is the next best thing.
    positions = [p for p in item.get("currentPositions") or [] if isinstance(p, dict)]
    title = next((p["title"] for p in positions if p.get("title")), "")
    return Person(
        id=str(item.get("id") or item.get("publicIdentifier") or url),
        name=name or item.get("fullName") or "",
        headline=item.get("headline") or title,
        url=url,
        location=location,
        company_url=company_url,
    )


def find_people(company_url: str, prefs: PeoplePrefs, token: str, location: str = "") -> tuple[list[Person], int]:
    """(people, items billed)."""
    items = run_actor(PEOPLE_ACTOR, people_input(company_url, prefs, location), token)
    people = [parse_person(item, company_url) for item in items]
    return [p for p in people if p], len(items)
