# Run Jobbird without your Mac

Use one paid Render Docker web service with a persistent disk; `render.yaml` describes this layout.
API, existing React page and preparation worker run together. No physical device is needed to keep it running.

## Budget to revisit at deployment

Owner asked on 3 Nov 2026 to retain this estimate: **US$40–65/month for about 100 applications**,
or **US$60–85/month if the larger server is needed**, before tax and existing coding subscriptions.
This is a planning estimate, not a spending limit or authorization to provision services; recheck prices before deployment.

| Item | Monthly estimate |
| --- | ---: |
| Render Starter server | $7 |
| Persistent disk, 1 GB | $0.25 |
| Browserbase Developer, 100 browser hours | $20 |
| 100 tailored CVs, prior measured average of ~$0.12 each | ~$12 |
| Haiku conversations and ranking | ~$1–3 |
| Apify discovery | $0 within its $5 free credit, or $19 for Starter |
| Small backup storage allowance | ~$1–3 |
| Total | ~$41–65 |

Assume about 10 browser minutes per application (~17 hours/month); idle review sessions and retries increase usage.
Render's 2 GB server costs $25 instead of $7 (+$18/month); check PDF-rendering memory before choosing it.
The current Apify cap is $5 of usage, so discovery stops at that cap unless deliberately changed.
No separate frontend hosting or database subscription is included or needed for this single-service layout.
Confirm Browserbase keep-alive eligibility on the selected plan and configure usage limits before launch.

Pricing checked for the estimate: [Render](https://render.com/pricing),
[Browserbase](https://www.browserbase.com/pricing), [Apify](https://apify.com/pricing),
[Claude API](https://platform.claude.com/docs/en/about-claude/pricing); CV measurements: [model-test.md](model-test.md).

| Option | Fit |
| --- | --- |
| Render + persistent disk | Recommended first version: existing SQLite/files, one service, automatic worker resume |
| VPS + Docker + persistent volume | Same container, more control, but you maintain HTTPS, backups and updates |
| Postgres + object storage + separate workers | Later, for multiple users or replicas; requires a persistence migration |

Render's disks survive restarts but attach to one service instance, so do not split this SQLite setup into
separate Render services or scale replicas. [Render disk documentation](https://render.com/docs/disks)

Use `JOBBIRD_PUBLIC_URL=https://<your-service>.onrender.com` and a random `JOBBIRD_ACCESS_TOKEN` of at least
32 characters. The browser login username is `jobbird`; the token is the password. TLS terminates at Render.
Set the provider API keys matching `jobbird.toml`; the Blueprint currently asks for Anthropic and Apify.
Basic authentication is suitable for this single-owner prototype; use real user sessions before adding users.

Upload the CV, facts and taste files privately into `/var/data` before starting preparation; personal data
and `.env` are excluded from the image. Existing DBs can be migrated using SQLite's backup API, not a live
file copy. Keep independent encrypted backups of the DB and CV artifacts; disk persistence alone is not backup.
After migration, import notes with `jobbird import-applications /var/data/application-notes`.
Do not put personal application files or model/browser credentials in Git.

Cloud form filling needs a hosted Chromium session and an owner-accessible live view. Browserbase is one
option; it documents Playwright/CDP connections. Configure the session's CDP endpoint as
`JOBBIRD_BROWSER_CDP_URL` (a secret), open the form through the provider's live view, then approve filling
through the application API. [Browserbase Playwright integration](https://www.browserbase.com/templates/playwright)
The session must survive CDP disconnects: create it with `keepAlive: true` on a supporting plan, or use
an equivalent provider setting, then set `JOBBIRD_BROWSER_KEEP_ALIVE_CONFIRMED=1` only after confirming it.
[Browserbase keep-alive behavior](https://www.browserbase.com/changelog/increased-reliability-for-keepalive)

The owner still handles sign-in, CAPTCHA, unsupported controls, navigation and Submit in live view, which
can be accessed from another device. Reuse a provider's persisted browser context if its plan supports it;
session expiry and login challenges remain possible. Browser service and model charges are separate.
The submission-policy change is still awaiting the owner's decision; no automatic submit capability exists.

Local checks: `uv run pytest -q`; browser adapter test uses `uv run --extra browser pytest tests/test_browser_live.py -q`.
Container build: `docker build -t jobbird-agentic .`. It binds port 8765 and requires the public URL/token
when binding outside loopback. `/healthz` is public and returns only `ok`; all app data requires authentication.
The container opts out of Chromium's unavailable kernel sandbox only for escaped, local CV HTML rendering,
and runs that renderer as the unprivileged `jobbird` user. Application sites use the separate hosted browser.

The new chat and review flow has an API contract in [application-api.md](application-api.md); frontend controls
have not been added in this backend change. Deployment and hosted-browser accounts are not provisioned here.
