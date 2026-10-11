# Job Sources Research

Research from 2026-06-06 conversation — notes on AU job APIs, scraping tools, and architecture options for Phase 5 (more coverage).

---

## TL;DR

Start with **Adzuna + JSearch APIs only** — no scraping, covers ~80% of the AU market including most Seek listings. Only reach for browser automation if API coverage is insufficient for specific boards.

---

## Australian Job APIs (no scraping required)

| Source | Free Tier | Notes |
|---|---|---|
| **Adzuna** | 100 calls/day | `api.adzuna.com/v1/api/jobs/au/` — official API, aggregates Seek/Jora/CareerOne. Best starting point. |
| **JSearch (RapidAPI)** | 200 req/month | Aggregates LinkedIn + Indeed + Glassdoor + Seek in one query. Good complement to Adzuna. |
| **SerpAPI Google Jobs** | 100 searches/month | Google Jobs indexes Seek, LinkedIn, Indeed, CareerJet. Most comprehensive single source. |
| **RemoteOK** | Unlimited | `remoteok.com/api` — free JSON API, good for remote/dev roles. |
| **Jobicy** | Unlimited | Free public API, remote jobs. |

### Seek
- **No official public API.** Seek is AU's #1 board but offers nothing for developers.
- Adzuna aggregates Seek listings, so you get partial coverage via API.
- Apify has paid scrapers if direct Seek access is needed.

### LinkedIn / Indeed
- LinkedIn: no public API for personal projects. Sourced via Apify actors
  (`harvestapi/linkedin-*`) — pay-per-result, run without cookies or a logged-in session, so no
  LinkedIn account is at risk. See the per-actor pricing notes for costs.
- Indeed: API shut down, no new access.
- Both also covered partially via JSearch or SerpAPI.

---

## Browser Automation (Seek only)

LinkedIn no longer needs this — it goes through the Apify actors. What follows now applies to Seek.

Use only if API coverage misses too many relevant listings.

**Key insight:** Perplexity Comet gets away with browsing Seek because it runs as a real Chromium browser in the user's own logged-in session — traffic is indistinguishable from a human using Chrome. Same principle applies here.

### Tool comparison

| Tool | Approach | Detection resistance | Notes |
|---|---|---|---|
| **CloakBrowser** | 32 C++ patches compiled into Chromium | 30/30 bot tests passed, reCAPTCHA v3 score 0.9 | Free/OSS, drop-in Playwright replacement — just change the import. Best choice if scraping is needed. |
| **Patchright** | Playwright fork, JS-level patches | High, proven on major job boards | 200k+ weekly downloads, mature. |
| **Camoufox** | Firefox C++ fork | 0% headless detection rate | Python-focused. |
| **Obscura** | Rust + V8, stealth mode | Unknown at scale | Lightest (6-7x less RAM), MCP server built-in, newest. |
| **Playwright vanilla** | Standard | Detected immediately | Don't use as-is for Seek. |

**CloakBrowser** is the recommendation if browser automation is needed — it patches at C++ compile time (not JS injection), so detectors see a real browser because it is one. Same Playwright API, change one import line.

---

## Recommended Phase 5 Architecture

```
Resume Profile (JSON stored in profile)
       ↓
Daily Cron — Vercel Cron Jobs (free, already on Vercel)
       ↓
Fetchers (parallel)
  ├── Adzuna API       → broad AU coverage, Seek aggregation
  └── JSearch API      → LinkedIn/Indeed/Glassdoor gap-fill
       ↓
Claude API — score each job against profile, filter to top matches
       ↓
Morning digest (email or in-app)
```

Optional later: add CloakBrowser scraper for direct Seek access if Adzuna's Seek coverage is incomplete.

---

## Things to Try (in order)

- [ ] Register Adzuna developer account — `developer.adzuna.com`
- [ ] Test Adzuna AU endpoint for relevant job categories (internships, grad roles)
- [ ] Add JSearch via RapidAPI, compare coverage vs Adzuna
- [ ] Wire Claude scoring against stored resume profile
- [ ] Set up Vercel Cron Job for daily morning run
- [ ] Evaluate if Adzuna + JSearch covers enough Seek listings, or if direct Seek scraping is worth it
- [ ] If scraping needed: try CloakBrowser (`github.com/CloakHQ/CloakBrowser`)
