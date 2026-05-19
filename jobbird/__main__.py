"""Command-line entrypoint — a thin wrapper over :mod:`jobbird.pipeline`."""

from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from datetime import date

import structlog
from rich.console import Console
from rich.table import Table

from jobbird import market_insight, store, tracker
from jobbird.models import SourceName
from jobbird.pipeline import build_brief
from jobbird.runtime_config import RuntimeConfig
from jobbird.sources import available_sources
from jobbird.writer import render_brief_markdown, write_brief

console = Console()


def _setup_logging(verbose: bool) -> None:
    level = logging.DEBUG if verbose else logging.INFO
    structlog.configure(
        wrapper_class=structlog.make_filtering_bound_logger(level),
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.dev.ConsoleRenderer(),
        ],
    )


def _parse_source_subset(arg: str | None) -> list[SourceName] | None:
    """Turn a ``--sources indeed,seek`` argument into SourceName values.

    Returns None when no subset was given (the pipeline then uses the
    runtime-config toggles).
    """
    if not arg:
        return None
    known = {s.value for s in available_sources()}
    names = [n.strip() for n in arg.split(",") if n.strip()]
    unknown = [n for n in names if n not in known]
    if unknown:
        raise SystemExit(
            f"Unknown source(s): {', '.join(sorted(unknown))}. "
            f"Known: {', '.join(sorted(known))}"
        )
    return [SourceName(n) for n in names]


def _resolve_target_date(arg: str | None) -> date:
    if not arg:
        return date.today()
    try:
        return date.fromisoformat(arg)
    except ValueError:
        raise SystemExit(f"Invalid --date '{arg}' — expected YYYY-MM-DD")


async def main_async(args: argparse.Namespace) -> int:
    _setup_logging(args.verbose)
    log = structlog.get_logger(__name__)

    target_date = _resolve_target_date(args.date)
    source_subset = _parse_source_subset(args.sources)
    config = RuntimeConfig.load()

    brief = await build_brief(
        target_date, config=config, source_subset=source_subset
    )

    # Always persist the structured sidecar + run log — the dashboard reads these.
    store.append_run_log(brief)
    store.save_brief(brief)

    md = render_brief_markdown(brief)
    if args.dry_run:
        console.print(md)
        log.info("run.dry_run_done")
        return 0

    path = write_brief(brief)
    log.info("run.done", brief=str(path))
    console.print(f"[green]Brief written:[/green] {path}")

    # Refresh today's market insight snapshot if missing. Off the critical
    # path — a failure here is logged but doesn't fail the run, since the
    # brief itself is the contract this command is documented to deliver.
    if store.load_insight(target_date) is None:
        try:
            insight = market_insight.generate_market_insight(
                target_date=target_date,
                jobs_for_frequency=list(brief.top_roles),
                config=config,
            )
            store.save_insight(insight)
            log.info("run.market_insight_saved", date=target_date.isoformat())
        except Exception as exc:  # noqa: BLE001 — non-critical
            log.warning("run.market_insight_failed", error=str(exc))
    return 0


def show_tracker(integrity: bool) -> int:
    """`jobbird tracker` — print the application pipeline; `--integrity` cleans it first."""
    if integrity:
        report = tracker.integrity_check()
        console.print(
            f"[cyan]Integrity:[/cyan] {report['total_before']} → {report['total_after']} "
            f"({report['duplicates_merged']} merged, "
            f"{report['statuses_normalized']} normalized, "
            f"{report['unrepairable_skipped']} dropped)"
        )

    apps = tracker.load_applications()
    if not apps:
        console.print("[dim]Tracker is empty — track a role from the dashboard or a brief.[/dim]")
        return 0

    counts = tracker.pipeline_counts(apps)
    table = Table(title=f"Application pipeline — {counts['open']} open / {counts['total']} total")
    table.add_column("Status", style="bold")
    table.add_column("Company")
    table.add_column("Title")
    table.add_column("Score", justify="right")
    table.add_column("Updated", style="dim")
    status_style = {
        "saved": "white",
        "applied": "cyan",
        "interview": "yellow",
        "offer": "green",
        "rejected": "red",
        "withdrawn": "dim",
    }
    for app in apps:
        style = status_style.get(app.status.value, "white")
        table.add_row(
            f"[{style}]{app.status.value}[/{style}]",
            app.company,
            app.title,
            str(app.score),
            app.updated_at.date().isoformat(),
        )
    console.print(table)
    return 0


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="jobbird", description="Daily Aus SWE job brief + application tracker")
    p.add_argument("command", nargs="?", choices=["tracker"], help="Subcommand (default: run the brief)")
    p.add_argument("--sources", help="Comma-separated subset, e.g. 'indeed,seek'")
    p.add_argument("--dry-run", action="store_true", help="Print brief instead of writing to vault")
    p.add_argument("--verbose", action="store_true", help="Debug-level logging")
    p.add_argument("--date", metavar="YYYY-MM-DD", help="Override today's date (for testing/backfill)")
    p.add_argument("--server", action="store_true", help="Start the FastAPI UI server instead of running the brief")
    p.add_argument("--integrity", action="store_true", help="With 'tracker': dedup + normalize the pipeline first")
    return p.parse_args()


def main() -> int:
    args = parse_args()
    if args.command == "tracker":
        return show_tracker(args.integrity)
    if args.server:
        from jobbird.server import run_server

        run_server()
        return 0
    return asyncio.run(main_async(args))


if __name__ == "__main__":
    sys.exit(main())
