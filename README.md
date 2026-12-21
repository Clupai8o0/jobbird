# jobbird

> **Archived (December 2026).** jobbird is retired: I now find and apply for jobs with an agent built on Grok.
> What it did and what I learned: [samridhlimbu.com/projects/jobbird](https://samridhlimbu.com/projects/jobbird).
> Unfinished work lives on two branches: `mc/build-agentic-job-applications-b882d6` (form-filling agent, worker
> and API) and `mc/jobbird-ui-directions-2b8573` (the fairy-wren redesign). Personal data was removed before publishing.

LinkedIn-first job finder. Apify pulls the data (no LinkedIn login, no cookies), an LLM ranks it against your CV.

The old dashboard app (multi-source scrapers, Next.js UI, tracker) is archived on the `archive/v0-dashboard` branch.

## Plan

Full plan: `docs/plan.md`.

| Stage | What | State |
| --- | --- | --- |
| 1. Find | Search LinkedIn jobs daily, rank them against your CV and what you want, sort them yes/no so jobbird learns | working (CLI and the local page) |
| 2. Apply | Tailored CV per job (true facts only), then fill applications for you to review; you press Submit | CV done |
| 3. Connect | Map people at the company, coach you towards a referral (talking points only; you do every action) | designed |

## Setup

```bash
uv sync
(cd web && npm install && npm run build)   # the page
cp .env.example .env   # set APIFY_TOKEN, ANTHROPIC_API_KEY, PROFILE_PATH
$EDITOR jobbird.toml    # job titles, locations, filters, LLM choice
```

## Use

```bash
uv run jobbird find --dry-run   # show what would be searched and the max cost; free
uv run jobbird find             # search, store, rank, show the best
uv run jobbird serve --open     # the page: yes/no on suggested jobs, check-ins, tailored CVs
uv run jobbird review           # the same yes/no in the terminal
uv run jobbird cv <job id>      # a tailored CV (PDF) for one job
uv run jobbird taste            # the "what I want" note (data/taste.md); edit "My words" freely
uv run jobbird list --status yes
uv run jobbird show <job id>
uv run jobbird people <job id>  # recruiters, managers, engineers at that company
uv run jobbird spend            # Apify spend this month against the [budget] cap
uv run jobbird install-daily    # run `jobbird daily` (last 24 h of jobs) every day at 7am
uv run pytest
```

## Cost

| Call | Actor | Price |
| --- | --- | --- |
| Jobs | `harvestapi/linkedin-job-search` | $0.001 per job + $0.001 per title searched |
| People | `harvestapi/linkedin-company-employees` (short mode) | $0.004 per person + $0.02 per company |
| Ranking | Claude Haiku 5.5 (default) | about 1 cent per 15 jobs |

Data lives in `data/` (git-ignored): `jobbird.db` (SQLite) and `taste.md`. A paid run that could pass the
monthly budget in `jobbird.toml` is refused.
