"""Application conversation and review API, mounted behind the server's security guard."""

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from jobbird.applications import Conflict, Ledger, Missing
from jobbird.application_history import history


class Message(BaseModel):
    content: str = Field(min_length=1, max_length=12000)
    request_id: str = Field(min_length=8, max_length=100)

    @field_validator("content")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Write a message.")
        return value.strip()


class Confirmation(BaseModel):
    kind: Literal["owner_confirmation", "receipt_reference"]
    reference: str = Field(min_length=1, max_length=4000)
    occurred_at: datetime

    @field_validator("reference")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Provide a submission confirmation or receipt reference.")
        return value.strip()

    @field_validator("occurred_at")
    @classmethod
    def timestamp(cls, value):
        if value.tzinfo is None or value > datetime.now(timezone.utc):
            raise ValueError("Use a past timestamp with a timezone.")
        return value


class FillApproval(BaseModel):
    review_digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    resume_label: str = Field("", max_length=1000)
    target_url: str = Field("", max_length=4000)


def router(cfg):
    routes = APIRouter()

    def call(method, *args):
        try:
            with Ledger(cfg.db_path) as ledger:
                return getattr(ledger, method)(*args)
        except Missing as exc:
            raise HTTPException(404, str(exc)) from exc
        except Conflict as exc:
            raise HTTPException(409, str(exc)) from exc

    @routes.post("/api/jobs/{job_id}/application")
    def start(job_id: str):
        return call("start", job_id)

    @routes.get("/api/applications")
    def applications(status: Literal["queued", "preparing", "needs_input", "ready_for_review", "failed", "submitted"] | None = None):
        return call("list", status)

    @routes.get("/api/application-history")
    def application_history():
        return history(cfg.db_path)

    @routes.get("/api/applications/{app_id}")
    def detail(app_id: str):
        return call("detail", app_id)

    @routes.post("/api/applications/{app_id}/messages")
    def message(app_id: str, body: Message):
        return call("message", app_id, body.content, body.request_id)

    @routes.post("/api/applications/{app_id}/retry")
    def retry(app_id: str):
        return call("retry", app_id)

    @routes.post("/api/applications/{app_id}/fill")
    def fill(app_id: str, body: FillApproval):
        import os
        if not os.environ.get("JOBBIRD_BROWSER_CDP_URL"):
            raise HTTPException(409, "A hosted browser connection has not been configured.")
        return call("queue_fill", app_id, body.review_digest, body.resume_label, body.target_url)

    @routes.post("/api/applications/{app_id}/confirmation")
    def confirmation(app_id: str, body: Confirmation):
        return call("confirm", app_id, body.kind, body.reference, body.occurred_at.isoformat())

    @routes.get("/api/applications/{app_id}/artifacts/{token}/{name}")
    def artifact(app_id: str, token: str, name: str):
        application = call("detail", app_id)
        url = f"/api/applications/{app_id}/artifacts/{token}/{name}"
        # Only published artifacts; never arbitrary paths, HTML, or a stale worker's files.
        if url not in application["artifacts"].values() or "/" in name or "/" in token:
            raise HTTPException(404, "No such artifact.")
        folder = cfg.db_path.parent / "applications" / app_id
        path = folder / token / name
        if not path.is_file() or not path.resolve().is_relative_to(folder.resolve()):
            raise HTTPException(404, "No such artifact.")
        return FileResponse(path, media_type="application/pdf" if name.endswith(".pdf") else "text/plain")

    return routes
