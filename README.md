# jobbird

Daily Australian software-engineering job brief, scraped to an Obsidian vault — plus a job tracker for the roles you decide to act on.

Built for one person (Samridh). Two halves:

- **Brief** — reads job boards, filters out definitely-wrong roles, ranks the rest, writes a single markdown brief into today's daily note, and stops. Discovery only — never applies, follows, registers, or submits anything.
- **Tracker** — a job-pipeline manager (ported in spirit from the [career-ops](https://github.com/santifer/career-ops) CLI): push a role from a brief into the tracker, then move it through `saved → applied → interview → offer` (or `rejected`/`withdrawn`). Lives in `data/tracker.json`.

## What it does

Once per day:

1. Scrapes Indeed, Seek, DeakinTalent, target-employer career pages, Meetup, Eventbrite.
2. Filters out: non-SWE titles (WordPress, IT support, …), citizen/PR-only roles, wrong-city listings, and anything already in `applications.md`.
3. Scores survivors 0–100 (target employer, recency, visa clarity, grad/intern, remote).
4. Picks the top 5, asks Claude for one-line fit notes + a single "today's action" sentence.
5. Writes `~/brain/50-journal/daily/YYYY-MM-DD-job-brief.md` and adds a pointer line to today's daily note.

LinkedIn is sourced through Apify actors (`harvestapi/linkedin-*`) rather than a direct scrape — no cookies and no logged-in session, so there's no LinkedIn account at risk. The brief also generates a manual LinkedIn search URL to click.

## Job tracker

The tracker is jobbird's application-pipeline manager. It's the one piece of
jobbird that's a genuine database (`data/tracker.json`) rather than a cache.

- **From the dashboard** — the Jobs page has a **Track** button on each role; the **Tracker** page shows the pipeline with status-filter tabs, sorting, inline status changes, and per-application notes.
- **From the CLI** — `uv run python -m jobbird tracker` prints the pipeline. `--integrity` deduplicates roles, normalizes unknown statuses, and drops unrepairable records first.
- **From the API** — `GET/POST /api/tracker`, `PATCH/DELETE /api/tracker/{id}`, `POST /api/tracker/integrity`.

Tracking a role is idempotent — re-tracking the same company+title returns the existing entry instead of duplicating it. Every status change is recorded in the application's history.

## Install (macOS)

```bash
brew install uv
git clone <this repo> ~/dev/clupai/jobbird
cd ~/dev/clupai/jobbird
./scripts/install_macos.sh
$EDITOR .env  # set ANTHROPIC_API_KEY and VAULT_PATH
```

If you want DeakinTalent jobs, grab your `sessionid` cookie from a logged-in browser session and:

```bash
uv run python scripts/refresh_deakin_cookie.py
```

It's stored in the macOS Keychain under service `jobbird`, key `deakin_talent_session`. Your password never touches this codebase.

## Run it

```bash
# Full run, write brief to vault
uv run python -m jobbird

# Dry run — print brief to stdout, don't touch the vault
uv run python -m jobbird --dry-run

# Subset of sources (great for debugging selectors)
uv run python -m jobbird --sources indeed,employer_pages

# Verbose
uv run python -m jobbird --verbose

# Show the application tracker (add --integrity to dedup/normalize it first)
uv run python -m jobbird tracker
```

The brief is idempotent: running it twice in one day overwrites that day's brief and rewrites the daily-note pointer in place.

Every run also drops a structured JSON copy of the brief in `data/briefs/YYYY-MM-DD.json` and appends a one-line summary to `logs/run_history.jsonl` — these feed the dashboard (below).

## Dashboard UI

An optional local dashboard (Next.js) for browsing briefs, managing the application tracker, toggling sources, tuning scoring weights and filter rules, and triggering runs. Both servers must be running:

```bash
# Terminal 1 — backend API (port 8001)
uv run python -m jobbird --server

# Terminal 2 — frontend (port 3000)
cd ui && npm install && npm run dev   # then open http://localhost:3000
```

Sources, scoring weights, and filter rules edited in the UI are saved to `runtime_config.json` at the project root and are **read by every pipeline run** — CLI and dashboard share the same config. `.env`-style settings (vault path, Claude model, log level) are still written to `.env`.

## Schedule with cron

```cron
45 6 * * 1-5 cd /Users/samridh/dev/clupai/jobbird && /opt/homebrew/bin/uv run python -m jobbird >> /Users/samridh/dev/clupai/jobbird/logs/cron.log 2>&1
```

(Path to `uv` may differ — `which uv` to check. Weekdays only at 06:45.)

## Kill switch

If something goes weird mid-run:

```bash
pkill -f jobbird
```

If you want to disable the cron temporarily, comment out the line in `crontab -e`.

## Vault assumptions

The scraper reads three files (all optional — it degrades gracefully if any are missing):

| File | Used for |
| --- | --- |
| `00-meta/samridh-profile.md` | Context for Claude's one-liners |
| `20-areas/career/employers-target.md` | +40 score boost for these companies |
| `20-areas/career/applications.md` | Dedup — don't surface roles already applied to |

Format for both `employers-target.md` and `applications.md` is forgiving — markdown bullet lines with bold company names work. See `jobbird/filter.py` and `jobbird/ranker.py` for the regexes.

## Troubleshooting

**"DeakinTalent session expired"** — your cookie is dead. Log in via browser, grab the new `sessionid`, run `scripts/refresh_deakin_cookie.py`.

**"0 cards (selector drift?)" in logs** — a career page changed its HTML. Open the page in a browser, inspect the job-listing element, update the selector in `jobbird/sources/employer_selectors.yaml`.

**Seek returns nothing / shows a CAPTCHA** — stop and ask. Don't try to build CAPTCHA solving into this. Disable seek with `--sources indeed,employer_pages,...` until you've manually unblocked.

**Anthropic API errors** — the rest of the brief still ships. You'll see empty `Why this one:` lines and a deterministic "Apply to …" or "Skip the brief …" action. Set `ANTHROPIC_API_KEY` in `.env`.

**No vault at `~/brain`?** — set `VAULT_PATH` in `.env` to wherever your vault actually lives.

## Costs

Two Claude API calls per run (Sonnet-tier, short prompts). One run ≈ AU$0.01. If you see significantly more than that, something's looping.

## Don't

- Don't add auto-apply. Hard rule. The tracker records *your* status changes — it never submits anything.
- Don't scrape LinkedIn directly. Use the Apify actors — they run without cookies or a logged-in session, so there's no account to ban and nothing to break the cron.
- Keep the database surface small. The vault stays the source of truth for discovery; `data/tracker.json` is the *only* mutable database, and it holds nothing the brief pipeline reads.
- Don't add a learning layer until there are at least 3 months of brief data to learn from.

## Tests

```bash
uv run pytest
```

91 tests cover the filter rules, ranker scoring, salary parsing, source parsers, the markdown writer (including idempotency), the runtime-config layer, the source registry, the brief store, the application tracker (CRUD, dedup, integrity), and the pipeline orchestration.

## Layout

```
jobbird/
  __main__.py            # Thin CLI — brief run, --server, and the `tracker` subcommand
  pipeline.py            # Orchestration core: fetch → collect → filter → rank → annotate
  config.py              # Pydantic Settings (.env-driven secrets/paths)
  runtime_config.py      # RuntimeConfig — UI-editable source/scoring/filter knobs
  models.py              # JobPosting, Event, Hackathon, Brief, Application
  store.py               # JSON brief sidecars + run-history log (dashboard data)
  tracker.py             # Application pipeline manager — data/tracker.json CRUD + integrity
  server.py              # FastAPI backend for the dashboard UI
  browser.py             # Playwright session + stealth + UA/viewport rotation
  filter.py              # Title/location/visa filter + applications-log dedup
  ranker.py              # Config-weighted 0–100 scoring rule
  claude_summary.py      # Two Anthropic calls (role one-liner, today's action)
  writer.py              # Markdown render + vault writes (idempotent)
  sources/
    base.py              # Source abstract class + safe_fetch wrapper
    registry.py          # Self-registering Source registry (@register decorator)
    indeed.py            # httpx → Playwright fallback
    seek.py              # Playwright + stealth
    deakin_talent.py     # Keychain cookie auth
    employer_pages.py    # Direct-fetch career pages (YAML-driven selectors)
    gradconnection.py    # Playwright-scraped grad/intern listings
    meetup.py            # Public search
    eventbrite.py        # Public search; auto-splits hackathons by title
    employer_selectors.yaml
ui/                      # Next.js dashboard (see "Dashboard UI" above)
scripts/
  install_macos.sh
  refresh_deakin_cookie.py
tests/
```
