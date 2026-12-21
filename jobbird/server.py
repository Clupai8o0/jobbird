"""Local HTTP API behind the one page: sort suggested jobs yes/no, answer check-ins, make tailored CVs.

Local by default. It listens on 127.0.0.1, refuses any other Host header (so a website can't reach it through
DNS rebinding) and refuses writes that aren't JSON from this page (so a website can't post a form to it).
LLM work (learning, ranking, CVs) runs one task at a time on a background thread; the page polls /api/state.
Cloud mode requires an explicit HTTPS origin and a strong access token for the entire app.
Application conversations use their own durable, leased worker."""

from __future__ import annotations

import re
import base64
import secrets
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, closing
from urllib.parse import urlsplit
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from jobbird import __main__ as cli
from jobbird import application_api, application_worker, budget, config, tailor, taste
from jobbird.store import Store

WEB_DIST = config.ROOT / "web" / "dist"
DEV_PORT = 5173  # `npm run dev` in web/
LEARN_EVERY = 5  # learn in the background once this many answers are waiting to be learned
LEARNING = "learning from your answers"
SAME_SITE = {"same-origin", "none"}  # Sec-Fetch-Site from this page, or from typing the address
RECENT_YES = 10
CV_FILE = re.compile(r"\d+-[a-z0-9-]+(-report)?\.(pdf|md)")
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
CARD = ("id", "title", "company", "location", "posted_at", "applicants", "workplace", "employment", "salary",
        "score", "reason", "description", "status")


class Decision(BaseModel):
    verdict: Literal["yes", "no"]
    reason: str = Field("", max_length=2000)


class CheckInAnswer(BaseModel):
    rule: str = Field(max_length=500)
    answer: Literal["yes", "no", "later"]


class Session:
    """What the page has been shown, and what the background thread is doing. One owner, one page."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.current: dict | None = None  # the card on screen: {"id", "wildcard"}
        self.skipped: set[str] = set()
        self.wildcard_at = -1  # answer count when the last wildcard was shown, so skipping one doesn't bring another
        self.later: set[str] = set()  # check-ins put off until the server restarts
        self.tasks: list[str] = []  # background work queued or running, oldest first
        self.message = ""  # the last thing background work wants the owner to know
        self.tried: set[int] = set()  # answers a failed learn already tried, so a broken LLM isn't called every answer
        self.cvs: dict[str, dict] = {}  # job id -> {"state": "making"} or {"state": "failed", "error"}


def safe_url(url: str | None) -> str:
    return url if url and re.match(r"https?://", url) else ""


def card(row) -> dict:
    job = {k: row[k] for k in CARD}
    job["easy_apply"] = bool(row["easy_apply"])
    job["url"], job["apply_url"] = safe_url(row["url"]), safe_url(row["apply_url"])
    return job


def create_app(cfg: config.Config, port: int = 8765, dev: bool = False, extra_hosts: tuple[str, ...] = (),
               run: Callable[[Callable[[], None]], object] | None = None,
               public_url: str = "", access_token: str = "", application_worker_enabled: bool = True) -> FastAPI:
    """``run(fn)`` runs background work; tests pass one that runs it at once."""
    pool = None

    @asynccontextmanager
    async def lifespan(app):
        stop = threading.Event()
        thread = None
        if application_worker_enabled:
            thread = threading.Thread(target=application_worker.work, args=(cfg, stop), daemon=True,
                                      name="application-worker")
            thread.start()
        yield
        stop.set()
        if thread:
            thread.join(timeout=3)
        if pool:
            pool.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="jobbird", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    s = Session()
    cvs_dir = cfg.db_path.parent / "cvs"
    note_lock = threading.Lock()  # the note is read, changed and written by both requests and background work
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}", *extra_hosts}
    origins = {f"http://{h}" for h in hosts}
    if public_url:
        parsed = urlsplit(public_url)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
                or parsed.path not in ("", "/") or parsed.query or parsed.fragment or len(access_token) < 32):
            raise ValueError("Cloud mode requires an HTTPS origin and JOBBIRD_ACCESS_TOKEN of at least 32 characters.")
        if dev:
            raise ValueError("Cloud mode cannot enable the Vite development origin.")
        hosts.add(parsed.netloc)
        origins.add(f"https://{parsed.netloc}")
    if dev:
        origins |= {f"http://127.0.0.1:{DEV_PORT}", f"http://localhost:{DEV_PORT}"}
    if run is None:
        worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="jobbird")
        pool = worker
        run = worker.submit

    def open_store():
        return closing(Store(cfg.db_path))

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.url.path == "/healthz" and request.method == "GET":
            return PlainTextResponse("ok")
        if request.headers.get("host", "") not in hosts:
            return PlainTextResponse("jobbird only answers on this Mac.", 400)
        if public_url or access_token:
            try:
                scheme, encoded = request.headers.get("authorization", "").split(" ", 1)
                user, password = base64.b64decode(encoded, validate=True).decode().split(":", 1)
                authorized = scheme.lower() == "basic" and user == "jobbird" and secrets.compare_digest(
                    password.encode(), access_token.encode())
            except (ValueError, UnicodeError):
                authorized = False
            if not authorized:
                return PlainTextResponse("Authentication required.", 401,
                                         headers={"WWW-Authenticate": 'Basic realm="jobbird", charset="UTF-8"'})
        if request.headers.get("sec-fetch-site", "none") not in SAME_SITE:  # browsers send it; a page can't fake it
            return PlainTextResponse("Refused: this came from another website.", 403)
        if request.method not in ("GET", "HEAD"):
            origin = request.headers.get("origin")
            if origin is not None and origin not in origins:
                return PlainTextResponse("Refused: this came from another website.", 403)
            if request.headers.get("content-type", "").split(";")[0].strip() != "application/json":
                return PlainTextResponse("Send JSON.", 415)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Content-Security-Policy"] = CSP
        return response

    # Background work ----------------------------------------------------------

    def submit(label: str, fn: Callable[[], None], after: Callable[[], None] | None = None) -> bool:
        """Queue ``fn`` unless the same work is already queued. False if it was. ``after`` runs once the label is
        gone, so it may queue the same work again."""
        with s.lock:
            if label in s.tasks:
                return False
            s.tasks.append(label)

        def task() -> None:
            try:
                fn()
            except Exception as exc:
                cli.console.print(f"[red]{label} failed: {type(exc).__name__}: {exc}[/]", markup=False)
                s.message = f"Something went wrong while {label} ({type(exc).__name__}). The server log has more."
            finally:
                with s.lock:
                    s.tasks.remove(label)
            if after:
                try:
                    after()
                except Exception as exc:
                    cli.console.print(f"[red]after {label}: {type(exc).__name__}: {exc}[/]", markup=False)

        run(task)
        return True

    def maybe_learn(store: Store) -> None:
        """Learn once LEARN_EVERY answers are new, or once the cards run out, so the next cards use them.
        Answers a failed learn already tried don't count again: it waits for new ones."""
        with s.lock:
            fresh = len({a["id"] for a in store.unlearned()} - s.tried)
            if fresh >= LEARN_EVERY or (fresh and store.next_undecided(s.skipped, cli.MIN_SUGGEST) is None):
                submit(LEARNING, learn, after=learn_again)

    def learn_again() -> None:
        """Answers that came in while learning ran (their request found it queued) are picked up here."""
        with open_store() as store:
            maybe_learn(store)

    def learn() -> None:
        """Fold new answers into the note. New check-ins wait for the owner as "later"; nothing is asked here."""
        with open_store() as store:
            answers = [dict(a) for a in store.unlearned()]
            if not answers:
                return
            ids = {a["id"] for a in answers}
            with s.lock:
                s.tried |= ids
            result = cli.learn_step(cfg, store, answers)
            if result is None:
                s.message = "Couldn't learn from your answers this time; jobbird tries again after more answers."
                return
            new_learned, check_ins = result
            with note_lock:
                if new_learned is not None:
                    note = taste.set_section(taste.load(cfg.taste_path), "Learned", new_learned)
                    taste.save(cfg.taste_path, note)
            for c in check_ins:
                store.save_checkin(c.rule, c.question, "later")
            store.mark_learned(ids)
            with s.lock:
                s.tried -= ids
            s.message = f"Learned from {len(answers)} answers." + (" A question is waiting for you." if check_ins else "")
            cli.rerank_recent(cfg, store)

    def rerank() -> None:
        with open_store() as store:
            cli.rerank_recent(cfg, store)

    def rank_new() -> None:
        with open_store() as store:
            cli.rank_unscored(cfg, store)

    def make_cv(job_id: str) -> None:
        with open_store() as store:
            job = dict(store.get(job_id))
        try:
            draft = tailor.tailor(job, cfg.profile_text(), tailor.load_facts(cfg.facts_path),
                                  cli.ask_llm(cfg, cfg.cv, tailor.MAX_TOKENS))
            tailor.save(draft, job, cvs_dir, cfg.cv.model)
        except Exception as exc:
            with s.lock:
                s.cvs[job_id] = {"state": "failed", "error": str(exc) if isinstance(exc, tailor.TailorError)
                                 else f"{type(exc).__name__}; the server log has more."}
            if not isinstance(exc, tailor.TailorError):
                raise
        else:
            with s.lock:
                s.cvs.pop(job_id, None)

    def cv_state(job) -> dict:
        if job["id"] in s.cvs:
            return s.cvs[job["id"]]
        stem = tailor.cv_stem(job)
        files = {kind: f"/files/cvs/{stem}{end}" for kind, end in (("pdf", ".pdf"), ("md", ".md"), ("report", "-report.md"))
                 if (cvs_dir / f"{stem}{end}").exists()}
        return {"state": "done", "files": files} if files else {"state": "none"}

    # The card -----------------------------------------------------------------

    @app.get("/api/next")
    def next_job():
        with s.lock, open_store() as store:
            if s.current:
                row = store.get(s.current["id"])
                if row and row["status"] == "new":
                    return {"job": card(row), "wildcard": s.current["wildcard"], "skipped": len(s.skipped)}
            job, wildcard = cli.pick(store, s.skipped, store.decision_count() != s.wildcard_at)
            if job and wildcard:
                s.wildcard_at = store.decision_count()
            s.current = {"id": job["id"], "wildcard": wildcard} if job else None
            return {"job": card(job) if job else None, "wildcard": wildcard, "skipped": len(s.skipped)}

    @app.post("/api/jobs/{job_id}/decide")
    def decide(job_id: str, body: Decision):
        with s.lock, open_store() as store:
            row = store.get(job_id)
            if not row:
                raise HTTPException(404, "No such job.")
            if row["status"] != "new":
                raise HTTPException(409, f"Already answered {row['status']}.")
            wildcard = bool(s.current and s.current["id"] == job_id and s.current["wildcard"])
            store.decide(job_id, body.verdict, body.reason.strip(), wildcard)
            if s.current and s.current["id"] == job_id:
                s.current = None
            maybe_learn(store)
        return {"ok": True}

    @app.post("/api/jobs/{job_id}/skip")
    def skip(job_id: str):
        with s.lock, open_store() as store:
            s.skipped.add(job_id)
            if s.current and s.current["id"] == job_id:
                s.current = None
            maybe_learn(store)
        return {"ok": True}

    @app.post("/api/skips/clear")
    def clear_skips():
        with s.lock:
            s.skipped.clear()
        return {"ok": True}

    @app.post("/api/undo")
    def undo():
        with s.lock:
            if LEARNING in s.tasks:
                raise HTTPException(409, "jobbird is learning from your answers right now; try again in a minute.")
            with open_store() as store:
                row = store.undo_last()
            if not row:
                raise HTTPException(409, "Nothing to undo: jobbird has already learned from your last answer.")
            s.current = {"id": row["job_id"], "wildcard": bool(row["wildcard"])}
        return {"ok": True}

    # Everything around the card -----------------------------------------------

    @app.get("/api/state")
    def state():
        with s.lock, open_store() as store:
            return {
                "tasks": list(s.tasks),
                "message": s.message,
                "reasons": taste.NO_REASONS,
                "checkins": [dict(r) for r in store.checkins("later") if r["rule"] not in s.later],
                "waiting": store.waiting(cli.MIN_SUGGEST),
                "unranked": len(store.unscored()),
                "unlearned": len(store.unlearned()),
                "spend": {"month": round(store.spent_since(budget.month_start()), 2), "cap": cfg.budget.monthly_usd},
                "cv_model": cfg.cv.model,
                "yes": [{"id": r["id"], "title": r["title"], "company": r["company"], "url": safe_url(r["url"]),
                         "cv": cv_state(r)} for r in store.recent("yes", RECENT_YES)],
            }

    @app.post("/api/checkins")
    def answer_checkin(body: CheckInAnswer):
        with s.lock, open_store() as store:  # two quick clicks can't both answer it
            waiting = {r["rule"]: r["question"] for r in store.checkins("later")}
            if body.rule not in waiting:
                raise HTTPException(404, "That question isn't waiting any more.")
            if body.answer == "later":
                s.later.add(body.rule)
                return {"ok": True}
            if body.answer == "yes":
                # The rule goes into the note before the check-in is saved as answered, which is never asked again.
                with note_lock:
                    taste.save(cfg.taste_path, taste.add_confirmed(taste.load(cfg.taste_path), body.rule))
            store.save_checkin(body.rule, waiting[body.rule], body.answer)
            if body.answer == "yes":
                submit("re-ranking with your new rule", rerank)
        return {"ok": True}

    @app.post("/api/rank")
    def rank_jobs():
        submit("ranking new jobs", rank_new)
        return {"ok": True}

    @app.post("/api/jobs/{job_id}/cv")
    def cv(job_id: str):
        with s.lock, open_store() as store:
            row = store.get(job_id)
            if not row:
                raise HTTPException(404, "No such job.")
            if row["status"] != "yes":
                raise HTTPException(409, "CVs are made only for jobs you said yes to.")
            if not cfg.profile_text():
                raise HTTPException(409, "No CV found: set PROFILE_PATH in .env to your cv-master.md.")
            before = s.cvs.get(job_id)
            if before and before["state"] == "making":
                raise HTTPException(409, "That CV is already being made.")
            s.cvs[job_id] = {"state": "making"}
            if not submit(f"making the CV for job {job_id}", lambda: make_cv(job_id)):  # the last try is still ending
                if before:
                    s.cvs[job_id] = before
                else:
                    s.cvs.pop(job_id)
                raise HTTPException(409, "That CV is still being made; try again in a moment.")
        return {"ok": True}

    @app.get("/files/cvs/{name}")
    def cv_file(name: str):
        path = cvs_dir / name
        if not CV_FILE.fullmatch(name) or not path.is_file():
            raise HTTPException(404, "No such file.")
        kind = "application/pdf" if name.endswith(".pdf") else "text/plain; charset=utf-8"
        return FileResponse(path, media_type=kind, content_disposition_type="inline")

    app.include_router(application_api.router(cfg))

    if WEB_DIST.is_dir():
        app.mount("/", StaticFiles(directory=WEB_DIST, html=True), name="page")
    else:
        @app.get("/")
        def no_page():
            return PlainTextResponse("The page isn't built yet: cd web && npm install && npm run build")

    return app
