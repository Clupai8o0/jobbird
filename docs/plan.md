# jobbird build plan (12 Oct 2026)

Finish stage 1 as a working daily loop with no UI yet, then stage 2, then stage 3.
Why each choice was made: `.claude/handoff.md` (decisions 1-23).

## Stage 1: find (now)

| Step | What | Done when |
| --- | --- | --- |
| M1 Taste loop | `jobbird review`: yes/no with one-tap reasons; a "what I want" note (My words / Confirmed / Learned) the ranker reads; 1 in 10 suggestions is a wildcard; check-ins before cutting a whole area | your yes/no answers change the next ranking |
| M2 Spend cap | every Apify run logged; $10/month hard cap, warning at $8; `jobbird spend` | a run that could pass the cap is refused |
| M3 Daily run | `jobbird daily` at 7am (launchd): jobs from the last 24 h, ranked | new jobs are waiting each morning |
| M4 Server | small HTTP API over the same functions | **Built 14 Oct: `jobbird serve` (jobbird/server.py)** |

## Stage 2: apply (next)

| Step | What |
| --- | --- |
| A1 CV per job | tailored CV (PDF) from `cv-master.md`, true facts only, shows what changed. **Approved 14 Oct (`jobbird cv`, Opus 5.5; owner skimmed, may revise; model test in `docs/model-test.md`)** |
| A2 Answer memory | learns from applications you approved; view and delete it |
| A3 Two fill prototypes | Chrome extension with a chat panel vs a jobbird-controlled browser; Easy Apply first, then the top 2 portals; compare, then pick one |
| A4 Done detection | notices your own Submit click; never clicks it |

## Stage 3: connect (after)

| Step | What |
| --- | --- |
| C1 People store | one record per person, linked to companies; refresh dates; yours only |
| C2 Map a company | button with the price first: 30 full profiles + 10 Deakin alumni + posts of the top 8 (~$0.50) |
| C3 Warmth + ladder | you know them (LinkedIn export), alumni, shared ground; notice, give, ask, referral; you tick what you did |
| C4 Coaching | talking points and short advice only, never the message; the 6 plays; one project on shared themes; 1-2 post ideas a week |
| C5 Moments | daily new posts for people on your ladder and for company pages |

## UI (later)

One React (Vite) page over the M4 API; Tauri turns it into the desktop app.
**Built 14 Oct (`web/`):** yes/no card with reasons, undo, check-ins, ranking button, recent yeses with CV buttons.

## Hard rules (CLAUDE.md)

Never submit. Never act on LinkedIn. Never write the message. True facts only. LinkedIn data only through Apify.
