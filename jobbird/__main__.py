"""CLI: find jobs, sort them yes/no so jobbird learns what you want, and keep Apify spend under a cap."""

from __future__ import annotations

import argparse
import os
import plistlib
import shutil
import subprocess
import sys
import webbrowser
from dataclasses import asdict, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path

from rich.console import Console
from rich.markup import escape
from rich.table import Table
from rich.text import Text

from jobbird import budget, config, linkedin, llm, rank, tailor, taste
from jobbird.apify import ApifyError
from jobbird.store import Store

console = Console()

WILDCARD_EVERY = 10  # every 10th suggestion comes from outside your usual picks
WILDCARD_SCORES = (25, 59)
MIN_SUGGEST = 11  # the ranker scores a job that breaks your rules 10 or less: never suggest those
RELEARN_DAYS = 14  # after learning, re-rank waiting jobs first seen this recently
DESC_PREVIEW = 600
LAUNCH_LABEL = "com.jobbird.daily"


def ask_llm(cfg: config.Config, prefs: config.LLMPrefs | None = None, max_tokens: int = 4000):
    """``ask(system, prompt)`` for rank, taste and tailor. Any provider error prints and returns "" so the run goes on."""

    def ask(system: str, prompt: str) -> str:
        try:
            return llm.complete(system, prompt, prefs or cfg.llm, max_tokens)
        except Exception as exc:
            console.print(f"[red]LLM call failed: {escape(f'{type(exc).__name__}: {exc}')}[/]")
            return ""

    return ask


# Finding ------------------------------------------------------------------


def run_find(cfg: config.Config, store: Store, prefs: config.SearchPrefs, purpose: str) -> int:
    """Search, log the spend, store. Returns how many jobs were new."""
    max_cost = linkedin.jobs_max_cost(prefs)
    warning = budget.check(store, cfg.budget, max_cost)
    if warning:
        console.print(f"[yellow]{warning}[/]")
    # Count the max cost before the run starts, so a run that fails, times out or overlaps another still counts.
    row = store.log_spend(linkedin.JOBS_ACTOR, purpose, 0, max_cost)
    try:
        jobs, billed = linkedin.search_jobs(prefs, cfg.apify_token)
    except ApifyError as exc:
        if not exc.started:
            store.drop_spend(row)
        raise
    cost = linkedin.jobs_cost(billed, linkedin.searches(prefs))
    store.settle_spend(row, billed, cost)
    new = store.upsert_jobs(jobs)
    console.print(f"Got {len(jobs)} jobs, {new} new (about ${cost:.3f}).")
    return new


def cmd_find(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    s = cfg.search
    console.print(f"Searching LinkedIn: {len(s.titles) * len(s.locations)} title x location pairs, "
                  f"up to {s.max_items} each (max ~${linkedin.jobs_max_cost(s):.2f}).")
    if args.dry_run:
        console.print(linkedin.jobs_input(s))
        return 0
    run_find(cfg, store, s, "find")
    if not args.no_rank:
        rank_unscored(cfg, store)
    show_jobs(store.top(args.limit))
    return 0


def cmd_daily(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    """The 7am run: only jobs posted in the last 24 hours, so repeats aren't paid for again."""
    console.print(f"jobbird daily run {datetime.now().isoformat(timespec='minutes')}")
    new = run_find(cfg, store, replace(cfg.search, posted_limit="24h"), "daily")
    rank_unscored(cfg, store)
    console.print(f"{new} new jobs. Sort them with `jobbird review`.")
    return 0


# Ranking ------------------------------------------------------------------


def rank_rows(cfg: config.Config, store: Store, rows: list[dict]) -> None:
    if not rows:
        return
    profile = cfg.profile_text()
    if not profile:
        console.print("[yellow]No profile found (PROFILE_PATH in .env); ranking on level and location only.[/]")
    console.print(f"Ranking {len(rows)} jobs with {cfg.llm.provider}/{cfg.llm.model}...")

    def save(batch: dict[str, tuple[int, str]]) -> None:
        for job_id, (score, reason) in batch.items():
            store.set_score(job_id, score, reason)

    scores = rank.rank(rows, profile, ask_llm(cfg), save, taste.load(cfg.taste_path))
    missed = [r["id"] for r in rows if r["id"] not in scores]
    if missed:
        # An old score may predate a new rule, so drop it rather than keep suggesting the job on it.
        store.clear_scores(missed)
        console.print(f"[yellow]{len(missed)} jobs came back unscored; `jobbird rank` retries them.[/]")


def rank_unscored(cfg: config.Config, store: Store) -> None:
    rank_rows(cfg, store, [dict(r) for r in store.unscored()])


def cmd_rank(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    rank_unscored(cfg, store)
    show_jobs(store.top(args.limit))
    return 0


# Reviewing: yes/no, and learning from it ----------------------------------


def pick(store: Store, shown: set[str], allow_wildcard: bool = True):
    """(job, is_wildcard). Every WILDCARD_EVERY-th answer is asked about a job outside your usual picks."""
    if allow_wildcard and (store.decision_count() + 1) % WILDCARD_EVERY == 0:
        job = store.next_undecided(shown, *WILDCARD_SCORES, shuffle=True)
        if job:
            return job, True
    return store.next_undecided(shown, MIN_SUGGEST), False


def show_card(job, wildcard: bool) -> None:
    console.print()
    if wildcard:
        console.print("[magenta]Wildcard:[/] outside what you usually pick. Your answer tells jobbird whether to widen.")
    console.print(Text(f"{job['title']} at {job['company']}  ({job['location'] or 'location n/a'})", style="bold"))
    console.print(f"Score {job['score']}: {job['reason'] or ''}", markup=False)
    facts = [f"posted {(job['posted_at'] or '')[:10] or 'n/a'}"]
    if job["applicants"] is not None:
        facts.append(f"{job['applicants']} applicants")
    if job["easy_apply"]:
        facts.append("Easy Apply")
    facts += [x for x in (job["workplace"], job["employment"], job["salary"]) if x]
    console.print(" | ".join(facts), markup=False)
    console.print(job["url"] or "", markup=False)
    desc = (job["description"] or "").strip()
    if desc:
        console.print(desc[:DESC_PREVIEW] + ("..." if len(desc) > DESC_PREVIEW else ""), markup=False, style="dim")


def ask_user(prompt: str, default: str | None = "") -> str | None:
    """input(), but Ctrl-D or Ctrl-C gives ``default`` so answers so far still get learned."""
    try:
        return input(prompt)
    except (EOFError, KeyboardInterrupt):
        console.print()
        return default


def ask_no_reason() -> str | None:
    """The reason for a "no", or None if the owner backed out with Ctrl-C."""
    console.print("  ".join(f"{k} {v}" for k, v in taste.NO_REASONS.items()), markup=False)
    answer = ask_user("Why not? Numbers, then any words (e.g. '1 3 hates on-call'): ", None)
    if answer is None:
        return None
    raw = answer.split()
    tags = []
    while raw and raw[0] in taste.NO_REASONS:
        tags.append(taste.NO_REASONS[raw.pop(0)])
    return "; ".join(tags + ([" ".join(raw)] if raw else []))


def cmd_review(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    shown: set[str] = set()
    answered = 0
    wildcard_at = -1  # answer count when the last wildcard was shown, so skipping one doesn't bring another
    while answered < args.max:
        job, wildcard = pick(store, shown, store.decision_count() != wildcard_at)
        if not job:
            unranked = len(store.unscored())
            console.print(f"{unranked} jobs aren't ranked yet: run `jobbird rank`." if unranked else
                          "Nothing waiting. New jobs come with `jobbird daily` or `jobbird find`.")
            break
        if wildcard:
            wildcard_at = store.decision_count()
        show_card(job, wildcard)
        while True:
            key = ask_user("y yes | n no | s skip | o open | q quit > ", "q").strip().lower()[:1]
            if key == "o":
                webbrowser.open(job["url"])
            elif key in ("y", "n", "s", "q"):
                break
        if key == "q":
            break
        shown.add(job["id"])
        if key in ("y", "n"):
            # Ctrl-C at the reason quits and leaves this job undecided, in case the y/n was a slip.
            reason = ask_user("What's good about it? (Enter to skip): ", None) if key == "y" else ask_no_reason()
            if reason is None:
                break
            store.decide(job["id"], "yes" if key == "y" else "no", reason.strip(), wildcard)
            answered += 1
    if answered:
        console.print(f"\n{answered} answered.")
    relearn(cfg, store)
    return 0


def relearn(cfg: config.Config, store: Store) -> None:
    """Fold new answers into the note, put any check-ins to the owner, then re-rank waiting jobs."""
    answers = [dict(a) for a in store.unlearned()]
    # Check-ins the owner put off ("ask me later") come back first.
    check_ins = [taste.CheckIn(r["question"], r["rule"]) for r in store.checkins("later")]
    if not (answers or check_ins):
        return
    new_learned = None  # the new Learned body, or None to leave it as it is
    if answers:
        console.print(f"Learning from {len(answers)} answers...")
        result = learn_step(cfg, store, answers)
        if result is None:
            console.print("[yellow]Couldn't update what I want this time; I'll try again after your next review.[/]")
            answers = []
        else:
            new_learned, new_check_ins = result
            check_ins += new_check_ins
    answered = []
    for c in check_ins:
        answer = (ask_user(f"{c.question} [y/n, Enter = ask me later] ") or "").strip().lower()[:1]
        answered.append((c, {"y": "yes", "n": "no"}.get(answer, "later")))
    if not (answers or answered):
        return
    # Re-read just before writing, so edits the owner made meanwhile survive: only Learned and Confirmed change.
    note = taste.load(cfg.taste_path)
    if new_learned is not None:
        note = taste.set_section(note, "Learned", new_learned)
    for c, answer in answered:
        if answer == "yes":
            note = taste.add_confirmed(note, c.rule)
    # Write the note first: a check-in saved as answered is never asked again, so its rule must already be in it.
    taste.save(cfg.taste_path, note)
    for c, answer in answered:
        store.save_checkin(c.rule, c.question, answer)
    store.mark_learned([a["id"] for a in answers])
    if answers:
        console.print(f"\nWhat I've learned (edit {cfg.taste_path}):", markup=False)
        console.print(taste.sections(note).get("Learned") or "(nothing yet)", markup=False)
    if answers or any(answer == "yes" for _, answer in answered):
        rerank_recent(cfg, store)


def learn_step(cfg: config.Config, store: Store, answers: list[dict]) -> tuple[str | None, list[taste.CheckIn]] | None:
    """The LLM part of learning: (the new Learned body, or None if it didn't change; new check-ins).
    None if the LLM reply was unusable. Writes nothing: the caller re-reads the note just before it writes."""
    note = taste.load(cfg.taste_path)
    confirmed = {line.lstrip("- ").strip() for line in taste.sections(note).get("Confirmed", "").splitlines() if line.strip()}
    result = taste.learn(note, answers, set(store.checkin_rules()) | confirmed, store.checkin_rules("no"), ask_llm(cfg))
    if result is None:
        return None
    learned_note, check_ins = result
    learned = taste.sections(learned_note).get("Learned", "")
    return (learned if learned != taste.sections(note).get("Learned", "") else None), check_ins


def rerank_recent(cfg: config.Config, store: Store) -> None:
    """Re-rank waiting jobs first seen in the last RELEARN_DAYS, after the note changed."""
    since = (datetime.now(timezone.utc) - timedelta(days=RELEARN_DAYS)).isoformat(timespec="seconds")
    rank_rows(cfg, store, [dict(r) for r in store.undecided_since(since)])


def cmd_taste(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    console.print(f"{cfg.taste_path}\n", markup=False)
    console.print(taste.load(cfg.taste_path), markup=False)
    return 0


# Looking around -----------------------------------------------------------


def cmd_list(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    show_jobs(store.top(args.limit, args.min_score, args.status))
    return 0


def cmd_show(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    job = store.get(args.job_id)
    if not job:
        console.print(f"No job {args.job_id}")
        return 1
    console.print(f"[bold]{escape(job['title'])}[/] at [bold]{escape(job['company'])}[/]  ({escape(job['location'] or '')})")
    console.print(f"Score {job['score']}: {job['reason'] or 'not ranked'}  [{job['status']}]", markup=False)
    console.print(f"Posted {(job['posted_at'] or '')[:10]}, applicants {job['applicants']}, salary {job['salary'] or 'n/a'}, "
                  f"{job['workplace']} {job['employment']}, easy apply: {'yes' if job['easy_apply'] else 'no'}",
                  markup=False)
    console.print(f"LinkedIn: {job['url']}\nApply:    {job['apply_url']}\n", markup=False)
    console.print(job["description"] or "", markup=False)
    people = store.people_at(job["company_url"]) if job["company_url"] else []
    if people:
        show_people(people)
    return 0


def cmd_cv(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    job = store.get(args.job_id)
    if not job:
        console.print(f"No job {args.job_id}")
        return 1
    master = cfg.profile_text()
    if not master:
        console.print("[red]No CV found: set PROFILE_PATH in .env to your cv-master.md.[/]")
        return 1
    prefs = replace(cfg.cv, model=args.model or cfg.cv.model, effort=args.effort or cfg.cv.effort)
    console.print(f"Tailoring your CV for {escape(job['title'])} at {escape(job['company'])} with {prefs.model}...")
    try:
        draft = tailor.tailor(dict(job), master, tailor.load_facts(cfg.facts_path),
                              ask_llm(cfg, prefs, tailor.MAX_TOKENS))
    except tailor.TailorError as exc:
        console.print(f"[red]{escape(str(exc))}[/]")
        return 1
    paths = tailor.save(draft, dict(job), cfg.db_path.parent / "cvs", prefs.model)
    console.print(paths["report"].read_text(), markup=False)
    for kind, path in paths.items():
        console.print(f"{kind:7} {path}", markup=False)
    if "pdf" not in paths:
        console.print("[yellow]No PDF: jobbird needs Google Chrome (or set JOBBIRD_CHROME). Open the .html and print it.[/]")
        return 0
    if tailor.pages(paths["pdf"]) > 1:
        console.print("[yellow]The PDF runs past one page even at the smallest font.[/]")
    if args.open:
        webbrowser.open(paths["pdf"].as_uri())
    return 0


def cmd_people(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    job = store.get(args.job_id)
    if not job:
        console.print(f"No job {args.job_id}")
        return 1
    if not job["company_url"]:
        console.print(f"{job['company']} has no LinkedIn company page in the data; can't look up people.")
        return 1
    prefs = cfg.people
    if args.max > 0:
        prefs.max_items = args.max
    max_cost = linkedin.people_cost(prefs.max_items)
    warning = budget.check(store, cfg.budget, max_cost)
    if warning:
        console.print(f"[yellow]{warning}[/]")
    console.print(f"Looking up up to {prefs.max_items} people at {escape(job['company'])} (max ~${max_cost:.2f})...")
    row = store.log_spend(linkedin.PEOPLE_ACTOR, "people", 0, max_cost)
    try:
        people, billed = linkedin.find_people(job["company_url"], prefs, cfg.apify_token, job["location"])
    except ApifyError as exc:
        if not exc.started:
            store.drop_spend(row)
        raise
    store.settle_spend(row, billed, linkedin.people_cost(billed))
    store.save_people(people)
    show_people([asdict(p) for p in people])
    return 0


def cmd_spend(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    since = budget.month_start()
    console.print(f"This month: ${store.spent_since(since):.2f} of ${cfg.budget.monthly_usd:.2f} (estimates from list prices)")
    table = Table()
    for col in ("what", "runs", "items", "usd"):
        table.add_column(col)
    for r in store.spend_by_purpose(since):
        table.add_row(r["purpose"], str(r["runs"]), str(r["items"]), f"{r['usd']:.3f}")
    console.print(table)
    return 0


def show_jobs(rows) -> None:
    """Best first, two lines a job, so it reads at any terminal width."""
    for r in rows:
        line = Text(f"{'--' if r['score'] is None else r['score']:>3}  ")
        line.append(r["title"] or "", style="bold")
        line.append(f" at {r['company']}  ({r['location'] or 'n/a'}, {(r['posted_at'] or '')[:10] or 'n/a'})")
        if r["status"] != "new":
            line.append(f"  [{r['status']}]", style="magenta")
        line.append(f"  {r['id']}", style="dim")
        console.print(line)
        if r["reason"]:
            console.print(Text(f"     {r['reason']}", style="dim"))


def show_people(rows) -> None:
    table = Table(title="People")
    for col in ("name", "headline", "where", "profile"):
        table.add_column(col, overflow="fold")
    for p in rows:
        table.add_row(*(Text(p[k] or "") for k in ("name", "headline", "location", "url")))
    console.print(table)


# The page -------------------------------------------------------------------


def cmd_serve(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    """Serve the yes/no page on this Mac only (127.0.0.1)."""
    import threading

    import uvicorn

    from jobbird import server

    store.close()  # each request opens its own: SQLite connections can't be shared across threads
    if not server.WEB_DIST.is_dir():
        console.print("[yellow]The page isn't built yet: cd web && npm install && npm run build[/]")
    public_url = os.environ.get("JOBBIRD_PUBLIC_URL", "")
    token = os.environ.get("JOBBIRD_ACCESS_TOKEN", "")
    if args.host not in {"127.0.0.1", "localhost", "::1"} and not public_url:
        raise ValueError("A public listener requires JOBBIRD_PUBLIC_URL and JOBBIRD_ACCESS_TOKEN.")
    app = server.create_app(cfg, args.port, dev=args.dev, public_url=public_url, access_token=token)
    url = public_url or f"http://127.0.0.1:{args.port}/"
    console.print(f"jobbird is at {url}  (Ctrl-C stops it)", markup=False)
    if args.open:
        threading.Timer(1.0, webbrowser.open, [url]).start()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
    return 0


def cmd_application_worker(cfg, store, args):
    import threading
    from jobbird.application_worker import tick, work
    store.close()
    if args.once:
        tick(cfg)
    else:
        try:
            work(cfg, threading.Event())
        except KeyboardInterrupt:
            pass
    return 0


def cmd_import_applications(cfg, store, args):
    from jobbird.application_history import import_notes
    store.close()
    result = import_notes(cfg.db_path, args.directory)
    console.print(f"Imported {result['imported']} new notes from {result['scanned']} files.")
    return 0


# The 7am job ----------------------------------------------------------------


def daily_plist(uv: str, root: Path) -> bytes:
    """launchd job that runs `jobbird daily` at 7am. launchd runs a missed time once the Mac wakes."""
    log = str(root / "logs" / "daily.log")
    return plistlib.dumps({
        "Label": LAUNCH_LABEL,
        "ProgramArguments": [uv, "run", "--directory", str(root), "jobbird", "daily"],
        "StartCalendarInterval": {"Hour": 7, "Minute": 0},
        "StandardOutPath": log,
        "StandardErrorPath": log,
    })


def launch_agent_path() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{LAUNCH_LABEL}.plist"


def cmd_install_daily(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    uv = shutil.which("uv")
    if not uv:
        console.print("[red]uv not found on PATH.[/]")
        return 1
    path = launch_agent_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    (config.ROOT / "logs").mkdir(exist_ok=True)
    path.write_bytes(daily_plist(uv, config.ROOT))
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", domain, str(path)], capture_output=True)
    done = subprocess.run(["launchctl", "bootstrap", domain, str(path)], capture_output=True, text=True)
    if done.returncode:
        console.print(f"[red]launchctl failed: {escape(done.stderr.strip())}[/]")
        return 1
    console.print(f"Daily run installed: 7am, log in {config.ROOT / 'logs' / 'daily.log'}. Undo: jobbird uninstall-daily")
    return 0


def cmd_uninstall_daily(cfg: config.Config, store: Store, args: argparse.Namespace) -> int:
    path = launch_agent_path()
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}", str(path)], capture_output=True)
    path.unlink(missing_ok=True)
    console.print("Daily run removed.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="jobbird", description="LinkedIn-first job finder")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("find", help="search LinkedIn for new jobs, then rank them")
    p.add_argument("--dry-run", action="store_true", help="print the Apify input and stop (costs nothing)")
    p.add_argument("--no-rank", action="store_true", help="skip the LLM ranking step")
    p.add_argument("--limit", type=int, default=20)
    p.set_defaults(fn=cmd_find)

    p = sub.add_parser("daily", help="the 7am run: jobs from the last 24 hours, ranked")
    p.set_defaults(fn=cmd_daily)

    p = sub.add_parser("review", help="say yes or no to suggested jobs; jobbird learns what you want")
    p.add_argument("--max", type=int, default=20, help="stop after this many answers")
    p.set_defaults(fn=cmd_review)

    p = sub.add_parser("taste", help="show the 'what I want' note")
    p.set_defaults(fn=cmd_taste)

    p = sub.add_parser("rank", help="rank any jobs that are not scored yet")
    p.add_argument("--limit", type=int, default=20)
    p.set_defaults(fn=cmd_rank)

    p = sub.add_parser("list", help="show stored jobs, best first")
    p.add_argument("--limit", type=int, default=20)
    p.add_argument("--min-score", type=int, default=0)
    p.add_argument("--status", choices=["new", "yes", "no"], default="", help="only jobs with this answer")
    p.set_defaults(fn=cmd_list)

    p = sub.add_parser("show", help="show one job in full")
    p.add_argument("job_id")
    p.set_defaults(fn=cmd_show)

    p = sub.add_parser("cv", help="write a CV tailored to one job, true facts only (PDF)")
    p.add_argument("job_id")
    p.add_argument("--model", default="", help="override [cv] model")
    p.add_argument("--effort", default="", choices=["", "low", "medium", "high"], help="override [cv] effort")
    p.add_argument("--open", action="store_true", help="open the PDF when done")
    p.set_defaults(fn=cmd_cv)

    p = sub.add_parser("people", help="find people at a job's company")
    p.add_argument("job_id")
    p.add_argument("--max", type=int, default=0, help="override [people] max_items")
    p.set_defaults(fn=cmd_people)

    p = sub.add_parser("spend", help="Apify spend this month against the budget")
    p.set_defaults(fn=cmd_spend)

    p = sub.add_parser("serve", help="open the yes/no page in your browser (this Mac only)")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--host", default="127.0.0.1", help="cloud bind requires authenticated HTTPS public origin")
    p.add_argument("--open", action="store_true", help="open it in the browser")
    p.add_argument("--dev", action="store_true", help="also accept the Vite dev page (npm run dev in web/)")
    p.set_defaults(fn=cmd_serve)

    p = sub.add_parser("application-worker", help="resume durable application preparation (serve also runs this)")
    p.add_argument("--once", action="store_true", help="process at most one queued turn")
    p.set_defaults(fn=cmd_application_worker)

    p = sub.add_parser("import-applications", help="import application Markdown notes with source attribution")
    p.add_argument("directory", type=Path)
    p.set_defaults(fn=cmd_import_applications)

    p = sub.add_parser("install-daily", help="run `jobbird daily` every day at 7am (launchd)")
    p.set_defaults(fn=cmd_install_daily)

    p = sub.add_parser("uninstall-daily", help="stop the 7am run")
    p.set_defaults(fn=cmd_uninstall_daily)

    args = parser.parse_args(argv)
    try:
        cfg = config.load()
    except ValueError as exc:
        console.print(f"[red]{escape(str(exc))}[/]")
        return 1
    store = Store(cfg.db_path)
    try:
        return args.fn(cfg, store, args)
    except (ApifyError, budget.OverBudget) as exc:
        console.print(f"[red]{escape(str(exc))}[/]")
        return 1


if __name__ == "__main__":
    sys.exit(main())
