# jobbird

LinkedIn-first job finder for one person (Samridh, uni student in Melbourne). Rewritten 2026-10-11:
the old multi-source dashboard was dropped as bloat and lives on branch `archive/v0-dashboard`.

## Direction (owner's call)

- LinkedIn only for the first prototype. Build order: 1) find jobs, 2) apply, 3) connect with people at the company.
- Build one stage properly before adding the next. Don't re-add sources or pages.
- UI: one small local page (served by the local jobbird server) where the owner sorts suggested jobs yes/no.
  It grows into the app (desktop app is the end goal). No other pages until the owner asks for them.
- Stack (owner's call): Python server (the brain, behind an HTTP API) + one small React page built with Vite.
  Tauri wraps the same page into the desktop app later. No Next.js. Keep it tiny.
- LinkedIn *data* (jobs, people) comes only through Apify `harvestapi/*` actors. Never scrape LinkedIn directly
  or with a logged-in browser.
- Filling LinkedIn Easy Apply forms in the owner's logged-in session is allowed (owner's call 2026-10-11, ban risk
  accepted), in both the extension and the controlled browser. Fill only, at human pace, one application at a time.
- **jobbird never submits an application. Hard rule, no setting to change it.** It fills the form, the owner
  reviews (and can chat with the agent to change answers), and the owner presses Submit. Never click or
  trigger a submit/apply/send button in any code path, extension or controlled browser.
- **Tailored CVs and cover letters use only true facts.** jobbird tailors a CV per job from `cv-master.md`
  (`PROFILE_PATH`) plus facts the owner has told it: reorder, trim, reword only. Never add a skill, project,
  employer, date or number that isn't in the source. If a job needs something missing, tell the owner.
  Cover letters only when the form asks for one.
- **Stage 3 (networking) never acts on LinkedIn.** No follow, like, comment, message, connect or post from any
  code path. jobbird maps the company's people and suggests; the owner does every action.
- **jobbird never writes the message.** For comments, messages and posts it gives talking points and short advice
  only; the owner writes every word so it stays personal (owner's call 2026-10-12). CVs and form answers are not
  messages and are still filled in (stage 2).
- **People store:** each fetched profile is stored once (keyed by LinkedIn id) and reused across maps. Keep only
  public work facts (no emails, no photos); refresh profiles after 30 days, posts after 7. Sharing the store
  between users stays off until a privacy check (AU Privacy Act covers trading in personal info at any size).

Build plan: `docs/plan.md`. Decisions behind it: `.claude/handoff.md`.

## Layout

| File | Job |
| --- | --- |
| `jobbird/apify.py` | start an actor run, poll until done, read its dataset (not run-sync: it drops at 300 s) |
| `jobbird/linkedin.py` | actor inputs and output parsing for jobs and people |
| `jobbird/rank.py` | LLM scores jobs 0-100 against the CV in `PROFILE_PATH` and the taste note |
| `jobbird/taste.py` | the "what I want" note (`data/taste.md`): My words (owner only), Confirmed, Learned; learning from yes/no |
| `jobbird/tailor.py` | stage 2 A1: CV per job from `cv-master.md` + `data/facts.md`; truth check; PDF via headless Chrome |
| `jobbird/budget.py` | monthly Apify cap: refuse a run that could pass it |
| `jobbird/llm.py` | one `complete()` for anthropic / openai / gemini, plus `first_json()` for replies |
| `jobbird/store.py` | SQLite at `data/jobbird.db`: jobs, answers, check-ins, spend, people |
| `jobbird/__main__.py` | CLI: find, daily, review, taste, rank, list, show, cv, people, spend, serve, install-daily |
| `jobbird/server.py` | `jobbird serve`: API + the page on 127.0.0.1:8765; Host, Origin and JSON-only guards; LLM work on one background thread |
| `web/` | the one React page (Vite): `npm install && npm run build` makes `web/dist`; live edits: `npm run dev` + `jobbird serve --dev` |
| `scripts/compare_models.py` | paid test of LLMs on CV tailoring and ranking (results in `data/model-test/`) |
| `jobbird.toml` | shared defaults: search prefs, availability, people filters, LLM for ranking (`[llm]`) and CVs (`[cv]`), budget |
| `data/me.toml` | the user's own settings over `jobbird.toml` (git-ignored; example in `me.example.toml`) |

## Gotchas

- Server tests must stub `llm.complete`: an answer or skip that empties the queue starts learning (real LLM).
  The page learns after 5 new answers or when cards run out, never on a GET, then re-ranks waiting jobs from the
  last 14 days (cents with Haiku). The guard refuses `Sec-Fetch-Site` other than same-origin/none: the extension
  (A3) will need its own allowance.
- Haiku 5.5 may spend a small `max_tokens` budget on thinking and return no text. Keep budgets in the thousands.
- harvestapi's people mode is an exact string: `"Short ($4 per 1k)"`.
- First live run 12 Oct 2026: job-search and company-employees shapes match the parser. The job-search actor
  needs a one-time "approve permissions" click in the Apify console (FULL_PERMISSIONS); the people actors don't.
  Job search bills an "actor-start" ($0.001) per title x location search. Short-mode people have no headline:
  the title comes from `currentPositions`. The `entry`/`internship` level filter is worth keeping: a run without
  it added 29 jobs and none scored 40+.
- The Apify account (`clupai`, token in `.env` since 12 Oct 2026) is on the FREE plan: $5 of usage a month, which
  is what the `[budget]` cap in `jobbird.toml` is set to (lowered from $10 on 12 Oct). Apify stops runs when the credit is gone.
- The owner's LinkedIn data export is in `data/linkedin-export/` (basic export, 11 Oct 2026; what's usable is in
  `.claude/handoff.md` Q14). It holds other people's data: read only what's needed, never send it to outside models.
  The job-search input enums were checked against the actor's real input schema on 12 Oct 2026.
- `tailor.check()` catches new words, numbers, links and claim words (production, daily, team, "three"...), and
  checks each bullet only against its own project or role, so a fact can't move between items. It can't catch a
  new claim built from known words ("runner.ts is the only file with side effects" for "only file with DB side
  effects"). Headings, dates and employers are copied by code, so those can't change. A plain verb at a sentence
  start that isn't in `COMMON` counts as a name: that fails safe (the bullet goes back to the CV's words).
- Owner notes in cv-master.md must never reach a CV: write them as `> ` lines, `(Sam, 25 Oct 2026: ...)`, or with
  "don't link", "keep this off the resume", a `~/` path or "note:". `tailor.strip_notes()` removes those; any other
  note shape left in the final CV makes `tailor()` refuse it. Free-form notes without a marker get through.
- **Shared code, private settings** (owner, 6 Nov 2026: the infra stays open for anyone). `jobbird.toml` holds only
  defaults that suit anyone; a user's own search, availability and other choices go in `data/me.toml` (git-ignored,
  `JOBBIRD_ME` to point elsewhere; start from `me.example.toml`), merged over it key by key. Never put one person's
  facts in tracked code, prompts or `jobbird.toml`. Every machine that runs jobbird needs its own `data/me.toml`.
- `[availability]` rules (when the user can work: visa hours, study dates) are hard rules for the ranker, which also
  gets today's date. Old scores don't know about a rule change: run `jobbird rank --all` after editing them.
- LLM job scores move about +-10 between runs, so jobs near the 10 cut-off flip; citizenship jobs stay at 5-10.
- Apify prices in `linkedin.py` are list-price estimates; `jobbird spend` shows estimates, not the bill.
- Deakin's Statement of Results PDF (`webconnect.pdf`) is RC4-encrypted (edit-locked). GradConnection's upload rejects it
  with "Error - please try again"; an unencrypted copy (pypdf `decrypt('')` then rewrite, same content) uploads fine.
  T2 2026 results weren't out yet on 25 Oct 2026.
- CV PDFs show links in blue with short labels (Case study, Paper, GitHub, LinkedIn); the href stays whole and the .md keeps the source's words (owner, 3 Nov 2026).
- CV heading links point to the case study on samridhlimbu.com/projects/<slug> (owner, 27 Oct 2026), not the live site
  or GitHub: the case study links both. Items without a case study (MyMor, contract) keep their own link or none.

Run tests: `uv run pytest`.
