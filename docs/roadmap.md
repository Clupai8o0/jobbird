# jobbird — Roadmap

> **Status:** ✅ done · 🚧 in progress · ⏳ planned · 🔒 built but switched off
>
> **Why this exists:** the dashboard had 10 nav surfaces and ~9 scraper sources
> live at once. Too many options, most half-tested. We've stripped it back to a
> single job — *browse the Deakin Talent feed* — and put everything else behind
> a switch so we can re-introduce features **one at a time** and test each
> properly.

## Phase 0 — Core (shipping now)

**Just jobs, just Deakin Talent.**

- ✅ Jobs feed is the home page (`/` redirects to `/jobs`)
- ✅ Feed scoped to **Deakin Talent only** in the UI (`ui/lib/features.ts` → `ACTIVE_SOURCES`)
- ✅ Scraper scoped to **Deakin Talent only** (`runtime_config.json` → `sources_enabled`)
- ✅ Every other nav surface hidden behind a flag
- ✅ Jobs page keeps its useful controls (Top/All view, sort, High-Score / Visa-Friendly / Remote filters); the per-source filter pills were dropped since there's only one source now

Make this fast and reliable before anything else comes back.

## How the on/off switches work

Two files control everything:

| File | Controls | Layer |
| --- | --- | --- |
| `ui/lib/features.ts` | Which nav items / pages are visible, and which sources the feed displays (`ACTIVE_SOURCES`) | UI |
| `runtime_config.json` (`sources_enabled`) | Which sources the scraper actually fetches | Pipeline |

To bring a **page** back: flip its flag to `true` in `ui/lib/features.ts`. The
Sidebar reads straight from that object. Hidden pages still work by direct URL
(e.g. `/tracker`), so you can test one in isolation **before** re-linking it.

To add a **source** back: set it `true` in `runtime_config.json`
(`sources_enabled`), add its `source` string to `ACTIVE_SOURCES` in
`ui/lib/features.ts`, and re-run the pipeline.

> Onboarding has no nav entry — it's reached automatically via the first-run
> redirect in `OnboardingRedirect.tsx`, independent of these flags.

### Currently hidden 🔒 (pages — `features.*`)

| Surface | Flag | Notes |
| --- | --- | --- |
| Dashboard | `dashboard` | Brief summary landing page. (`/` now redirects to `/jobs` instead.) |
| Tracker | `tracker` | Application pipeline — works; pull back in once the feed is solid. |
| Events | `events` | Meetups / hackathons (needs a non-job source on). |
| Sources | `sources` | Toggle scraper sources. Hidden so we don't accidentally widen scope. |
| Parameters | `parameters` | Scoring weights + filter rules. |
| History | `history` | Past pipeline runs. |
| Run | `run` | Trigger a run from the UI. CLI (`uv run python -m jobbird`) still works. |
| Chat | `chat` | AI assistant — works; test on its own first. |
| Insights | `insights` | AI market insight. |

### Currently disabled 🔒 (sources — `runtime_config.json`)

| Source | State |
| --- | --- |
| `deakin_talent` | ✅ on |
| `indeed`, `seek`, `employer_pages`, `gradconnection`, `meetup`, `eventbrite`, `luma`, `devpost`, `linkedin` | 🔒 off |

## Rollout order (one at a time)

Each step: flip the flag → test the surface in isolation → confirm against real
Deakin data → leave it on. Don't start the next until the current one is solid.

### Phase 1 — Trust the feed
- ⏳ Verify Deakin Talent data quality (titles, companies, apply links, dates, scores)
- ⏳ Confirm the daily pipeline run produces a clean Deakin-only brief

### Phase 2 — Act on jobs
- 🔒 Re-enable **Tracker** — move roles through saved → applied → interview → offer
- 🔒 Re-enable **History** — sanity-check run-to-run consistency

### Phase 3 — Intelligence
- 🔒 Re-enable **Insights** (market insight)
- 🔒 Re-enable **Chat** (AI assistant) and test end-to-end against the Deakin feed

### Phase 4 — Operate from the UI
- 🔒 Re-enable **Run** (trigger pipeline from dashboard)
- 🔒 Re-enable **Parameters** (scoring/filter tuning) once defaults are trusted
- 🔒 Re-enable **Sources** when we're ready to widen scope

### Phase 5 — More coverage
- ⏳ Add a second source (e.g. `gradconnection` or `employer_pages`): turn it on
  in `runtime_config.json`, add its `source` string to `ACTIVE_SOURCES`
- 🔒 Re-enable **Events** once a non-job source is back
- 🔒 Re-enable **Dashboard** as a real landing summary
