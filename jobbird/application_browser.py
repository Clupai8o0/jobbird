"""Optional remote Chromium bridge: fill reviewed fields, never click or press keys.

The owner opens the application and signs in through their hosted browser's live view.
Only standard labelled text/select/file controls on the expected employer origin are supported.
"""

import os
from urllib.parse import urlsplit
from jobbird.application_agent import PreparationError


def origin(url):
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise PreparationError("The application must use an HTTPS employer URL.")
    return parsed.scheme, parsed.hostname, parsed.port or 443


def target(url):
    parsed = urlsplit(url)
    return origin(url), parsed.path.rstrip("/"), parsed.query


def fill_page(page, expected_url, answers, resume_label="", pdf=None):
    expected = target(expected_url)
    if target(page.url) != expected:
        raise PreparationError("Open the expected application in the remote browser first.")
    controls = []
    # Preflight every control before changing anything. No model-supplied selectors or code.
    for answer in answers:
        label, value = answer["question"], answer["answer"]
        control = page.get_by_label(label, exact=True)
        if control.count() != 1:
            raise PreparationError("A form label is missing or ambiguous; owner intervention required.")
        kind = control.evaluate("el => ({tag: el.tagName.toLowerCase(), type: el.type})")
        if kind["tag"] == "textarea" or (kind["tag"] == "input" and kind["type"] in {"text", "email", "tel", "url", "number"}):
            action = "fill"
        elif kind["tag"] == "select":
            action = "select"
        else:
            raise PreparationError("Only text, textarea and select controls can be filled automatically.")
        controls.append((control, action, value, label))
    upload = None
    if resume_label:
        upload = page.get_by_label(resume_label, exact=True)
        if (not pdf or not pdf.is_file() or upload.count() != 1
                or upload.evaluate("el => el.tagName.toLowerCase() === 'input' && el.type === 'file'") is not True):
            raise PreparationError("CV upload needs a PDF and one labelled file input.")
    filled = []
    for control, action, value, label in controls:
        if target(page.url) != expected:
            raise PreparationError("The browser navigated away; filling stopped.")
        if action == "select":
            control.select_option(label=value, timeout=5000)
        else:
            control.fill(value, timeout=5000)
        filled.append(label)
        page.wait_for_timeout(750)
    if upload:
        if target(page.url) != expected:
            raise PreparationError("The browser navigated away; upload stopped.")
        upload.set_input_files(str(pdf), timeout=10000)
        filled.append(resume_label)
    return filled


def fill(cfg, application, run):
    import json
    from playwright.sync_api import sync_playwright
    from jobbird.applications import Ledger

    endpoint = os.environ.get("JOBBIRD_BROWSER_CDP_URL", "")
    if not endpoint:
        raise PreparationError("Configure JOBBIRD_BROWSER_CDP_URL for a hosted browser.")
    if os.environ.get("JOBBIRD_BROWSER_KEEP_ALIVE_CONFIRMED") != "1":
        raise PreparationError("Confirm the hosted session persists after CDP disconnect before filling.")
    with Ledger(cfg.db_path) as ledger:
        if ledger.get(application["job_id"])["status"] != "yes":
            raise PreparationError("Job is no longer accepted; filling stopped.")
    payload = json.loads(run["payload"])
    if Ledger.digest(application) != payload["review_digest"]:
        raise PreparationError("The reviewed packet changed.")
    expected_url = payload["target_url"]
    expected = target(expected_url)
    pdf = None
    if payload["resume_label"]:
        url = application["artifacts"]["pdf"]
        parts = url.split("/")
        folder = cfg.db_path.parent / "applications" / application["id"]
        pdf = folder / parts[-2] / parts[-1]
        if not pdf.resolve().is_relative_to(folder.resolve()):
            raise PreparationError("Invalid CV artifact path.")
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp(endpoint, timeout=30000)
        pages = []
        for context in browser.contexts:
            for page in context.pages:
                try:
                    if target(page.url) == expected:
                        pages.append(page)
                except ValueError:
                    continue
        if len(pages) != 1:
            raise PreparationError("Open exactly one application tab on the expected employer origin.")
        filled = fill_page(pages[0], expected_url, application["packet"]["answers"], payload["resume_label"], pdf)
        # Provider must keep the session alive after this client disconnects, for owner review.
    packet = {**application["packet"], "message": "Filled the reviewed fields. Review the form in the browser; submission is still yours.",
              "filled_fields": filled, "form_filled": False}
    return packet, application["artifacts"]
