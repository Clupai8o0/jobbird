"""Restartable preparation worker, usable inside the web service or from the CLI."""

import logging
import threading
import re

from jobbird import application_agent, llm, tailor
from jobbird.applications import Ledger

log = logging.getLogger(__name__)


def prepare(cfg, application, run):
    profile = cfg.profile_text()
    if not profile:
        raise application_agent.PreparationError("Set PROFILE_PATH to a CV before preparing an application.")
    public_profile = application_agent.public_profile(profile)
    facts = tailor.load_facts(cfg.facts_path)
    artifacts = dict(application["artifacts"])
    folder = cfg.db_path.parent / "applications" / application["id"] / run["token"]
    if not artifacts:
        draft = tailor.tailor(application["job"], profile, facts,
                              lambda system, prompt: llm.complete(system, prompt, cfg.cv, tailor.MAX_TOKENS))
        # Each lease writes to its own directory; stale workers cannot overwrite published artifacts.
        paths = tailor.save(draft, application["job"], folder, cfg.cv.model, stem="cv")
        artifacts = {kind: f"/api/applications/{application['id']}/artifacts/{run['token']}/{path.name}"
                     for kind, path in paths.items() if kind in {"md", "pdf", "report"} and path.is_file()
                     and (kind != "pdf" or tailor.pages(path) == 1)}
    elif "pdf" not in artifacts and "md" in artifacts:
        # Retry rendering the saved CV on a later turn without paying to generate the CV again.
        parts = artifacts["md"].split("/")
        source = cfg.db_path.parent / "applications" / application["id"] / parts[-2] / parts[-1]
        html = source.with_suffix(".html")
        if html.is_file():
            folder.mkdir(parents=True, exist_ok=True)
            # Use the smallest supported type and refuse a multi-page result rather than uploading it.
            text = re.sub(r"(font-size: )\d+(?:\.\d+)?pt", rf"\g<1>{tailor.FONT_SIZES[-1]}pt", html.read_text(), count=1)
            (folder / "cv.html").write_text(text)
            if tailor.to_pdf(folder / "cv.html", folder / "cv.pdf") and tailor.pages(folder / "cv.pdf") == 1:
                artifacts["pdf"] = f"/api/applications/{application['id']}/artifacts/{run['token']}/cv.pdf"
    if artifacts != application["artifacts"]:
        with Ledger(cfg.db_path) as ledger:
            if not ledger.checkpoint_cv(run, artifacts):
                raise application_agent.PreparationError("Preparation lease expired; this result was not published.")
    packet = application_agent.plan(application, public_profile, facts,
                                     lambda system, prompt: llm.complete(system, prompt, cfg.llm, 6000))
    if "pdf" not in artifacts:
        packet["warnings"] = ["PDF unavailable. Markdown is available; PDF rendering will retry on the next conversation turn."]
    return packet, artifacts


def tick(cfg, stop=None, prepare_fn=prepare):
    """Claim one turn. External calls happen outside SQLite transactions."""
    with Ledger(cfg.db_path) as ledger:
        run = ledger.claim()
        if run is None:
            return False
        application = ledger.detail(run["application_id"])
    heartbeat_stop = threading.Event()

    def renew():
        while not heartbeat_stop.wait(20):
            with Ledger(cfg.db_path) as ledger:
                if not ledger.heartbeat(run):
                    return

    heartbeat = threading.Thread(target=renew, daemon=True, name="application-lease")
    heartbeat.start()
    try:
        if run.get("kind") == "fill":
            from jobbird.application_browser import fill
            packet, artifacts = fill(cfg, application, run)
        else:
            packet, artifacts = prepare_fn(cfg, application, run)
        if stop is None or not stop.is_set():
            with Ledger(cfg.db_path) as ledger:
                ledger.finish(run, packet, artifacts)
    except Exception as exc:
        # Provider exceptions may contain credentials or personal data: retain only the class in the ledger.
        log.error("Application preparation failed (%s)", type(exc).__name__)
        if stop is None or not stop.is_set():
            with Ledger(cfg.db_path) as ledger:
                if isinstance(exc, application_agent.PreparationError):
                    message = str(exc)
                elif run.get("kind") == "fill":
                    message = "Browser filling failed. Inspect the live view and re-approve the current packet to try again."
                elif isinstance(exc, tailor.TailorError):
                    message = "CV preparation failed its source or format checks. Check the master CV and retry."
                else:
                    message = f"{type(exc).__name__}: preparation failed; check configuration and retry."
                ledger.finish(run, {}, {}, error=message)
    finally:
        heartbeat_stop.set()
        heartbeat.join(timeout=2)
    return True


def work(cfg, stop):
    while not stop.is_set():
        try:
            did_work = tick(cfg, stop)
        except Exception as exc:
            log.error("Application queue unavailable (%s)", type(exc).__name__)
            did_work = False
        if not did_work:
            stop.wait(1)
