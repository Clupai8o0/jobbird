from __future__ import annotations

import hashlib
from datetime import date, datetime, timezone
from enum import Enum

from pydantic import BaseModel, Field, HttpUrl


class SourceName(str, Enum):
    indeed = "indeed"
    seek = "seek"
    deakin_talent = "deakin_talent"
    employer_pages = "employer_pages"
    gradconnection = "gradconnection"
    meetup = "meetup"
    eventbrite = "eventbrite"
    luma = "luma"
    devpost = "devpost"
    linkedin = "linkedin"


class StudentAvailability(str, Enum):
    """User-declared work-availability mode.

    Outside a study period, an international student on a Student visa can
    typically work full-time (rather than the 48 hours/fortnight cap), which
    makes summer / winter internships and full-time-only roles in-bounds. The
    pipeline uses this to widen internship discovery and relax filters that
    would otherwise hide full-time work for in-study students.
    """

    in_study = "in_study"  # capped; bias toward part-time + grad pathway
    on_break = "on_break"  # full-time OK; surface summer/winter internships
    graduated = "graduated"  # 485 / post-study; everything is in-bounds


class VisaStatus(str, Enum):
    accepts_485 = "accepts_485"
    international_supported = "international_supported"
    citizen_pr_required = "citizen_pr_required"
    unclear = "unclear"


class JobPosting(BaseModel):
    title: str
    company: str
    location: str
    posted_date: date | None = None
    snippet: str = ""
    url: HttpUrl
    source: SourceName
    visa: VisaStatus = VisaStatus.unclear
    remote_friendly: bool = False
    # Populated downstream
    score: int = 0
    why_this_one: str = ""
    salary_label: str = ""  # e.g. "$65k – $85k", "Competitive", ""

    def dedup_key(self) -> str:
        return f"{self.company.strip().lower()}|{self.title.strip().lower()}"


class Event(BaseModel):
    title: str
    organizer: str
    start: datetime
    location: str = ""
    url: HttpUrl
    source: SourceName


class Hackathon(BaseModel):
    title: str
    organizer: str
    start: date
    end: date | None = None
    location: str = ""
    url: HttpUrl
    source: SourceName


class SourceResult(BaseModel):
    name: SourceName
    ok: bool
    error: str | None = None
    jobs: list[JobPosting] = Field(default_factory=list)
    events: list[Event] = Field(default_factory=list)
    hackathons: list[Hackathon] = Field(default_factory=list)


class ApplicationStatus(str, Enum):
    """Canonical pipeline states for a tracked application.

    Ordered by pipeline progression — see :data:`STATUS_ORDER`. Ported from
    career-ops' ``templates/states.yml`` idea, trimmed to the states one job
    seeker actually moves a role through.
    """

    saved = "saved"
    applied = "applied"
    interview = "interview"
    offer = "offer"
    rejected = "rejected"
    withdrawn = "withdrawn"


# Pipeline progression order — higher index = further along. The terminal
# states (rejected/withdrawn) sit at the end so a "most advanced wins" dedup
# merge treats them as final rather than as a regression.
STATUS_ORDER: list[ApplicationStatus] = [
    ApplicationStatus.saved,
    ApplicationStatus.applied,
    ApplicationStatus.interview,
    ApplicationStatus.offer,
    ApplicationStatus.rejected,
    ApplicationStatus.withdrawn,
]

# States considered "open" — still actively in the pipeline.
OPEN_STATUSES: set[ApplicationStatus] = {
    ApplicationStatus.saved,
    ApplicationStatus.applied,
    ApplicationStatus.interview,
    ApplicationStatus.offer,
}


class StatusChange(BaseModel):
    """One entry in an application's status history."""

    status: ApplicationStatus
    at: datetime
    note: str = ""


class Application(BaseModel):
    """A job the user is tracking through their application pipeline.

    Stored mutably in ``data/tracker.json`` (see :mod:`jobbird.tracker`) — this
    is the one piece of jobbird that is genuinely a database rather than a
    cache of a vault file.
    """

    id: str
    company: str
    title: str
    url: HttpUrl
    location: str = ""
    source: SourceName | None = None
    score: int = 0
    status: ApplicationStatus = ApplicationStatus.saved
    notes: str = ""
    created_at: datetime
    updated_at: datetime
    history: list[StatusChange] = Field(default_factory=list)

    def dedup_key(self) -> str:
        return f"{self.company.strip().lower()}|{self.title.strip().lower()}"

    @staticmethod
    def make_id(company: str, title: str) -> str:
        """Deterministic id from company+title, so re-tracking a role is idempotent."""
        key = f"{company.strip().lower()}|{title.strip().lower()}"
        return hashlib.sha1(key.encode()).hexdigest()[:12]

    @classmethod
    def from_job(
        cls, job: JobPosting, *, status: ApplicationStatus = ApplicationStatus.saved
    ) -> "Application":
        now = datetime.now(timezone.utc)
        return cls(
            id=cls.make_id(job.company, job.title),
            company=job.company,
            title=job.title,
            url=job.url,
            location=job.location,
            source=job.source,
            score=job.score,
            status=status,
            created_at=now,
            updated_at=now,
            history=[StatusChange(status=status, at=now, note="tracked")],
        )


class Brief(BaseModel):
    generated_at: datetime
    target_date: date
    sources_run: list[SourceName]
    sources_failed: list[SourceName]
    roles_before_filter: int
    roles_after_filter: int
    runtime_seconds: float
    top_roles: list[JobPosting]
    all_roles: list[JobPosting] = Field(default_factory=list)
    events: list[Event]
    hackathons: list[Hackathon]
    today_action: str = ""
    linkedin_search: str = ""

    @property
    def weekday_str(self) -> str:
        return self.target_date.strftime("%A, %-d %B %Y")
