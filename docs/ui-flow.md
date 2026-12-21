# jobbird UI flow: what the real app does, and why

**In one line:** the a7 field-guide mockup is being rebuilt as the real React app, with sample data and no server yet. The changes below come from a two-round argument between Codex, Grok and DeepSeek, with Claude as judge.

Full arguments: `.claude/ux-debate/r1-*.md` (each model's own case) and `r2-*.md` (their answers to each other).

## The flow

| Stage | What you do | What jobbird does |
|---|---|---|
| First run | Sign in, add your CV, check what it read, say what you want | Runs the first search while you watch the jobs arrive |
| Today | Yes / No / Later on each suggested job | Sorts by fit, shows why, learns from your answers |
| Apply | Work through the tabs Ad, CV, Answers, Browser, Outcome, in any order | Drafts a true-facts CV and the answers, then fills the form while you watch |
| People | Read who works there and what to ask | Maps public work facts; you write and send everything yourself |
| Credits | See what this month still pays for | Shows a price on every paid button and logs every charge |

## Decisions

| # | Decision | Vote | Why |
|---|---|---|---|
| 1 | Show fit bands (strong, possible, wildcard) plus a reason, not "85 match" | 3-0 | Scores move about ±10 between runs, so the number promises more precision than it has |
| 2 | Skip becomes **Later** and carries over to the next day; a No sticks | 3-0 | You can sort for 5 minutes and come back without losing jobs |
| 3 | Reason chips name the company you just said no to | 2-0 | In the mockup the chips and the next job were about two different companies |
| 4 | Changing a Yes to No archives the application; it never deletes the CV or answers | 2-0 | Changing your mind shouldn't destroy paid work |
| 5 | Apply is a set of tabs you can revisit, with one "next step" bar; your own CV and applying by hand are allowed | 3-0 after round 2 | Real applications don't run in a straight line |
| 6 | Every CV line can show where it came from | 3-0 | The only way to trust a reworded CV is to check it |
| 7 | Chat suggests a change to an answer; you accept it before it applies | 2-0 | A chat box is where a stray sentence becomes a "fact" |
| 8 | Browser shows who is in control (jobbird filling / you), with Pause and Take over; "applied" only after you confirm | 3-0 | Logins, captchas and odd questions happen; Submit is always yours |
| 9 | Make CV leaves the Today footer; Today shows "N saved jobs without a CV" | 2-1 | Paid work shouldn't sit next to the Yes/No buttons |
| 10 | People can be opened from any saved job at any time, as a side link | 2-1 | Talking to someone can change whether you apply |
| 11 | People cards cite a public fact; no advice to comment or post | 3-0 | Advice to comment pushed toward acting on LinkedIn, which stage 3 rules out |
| 12 | Outcome tab: follow-up date and your own result (waiting, interview, no); Gmail watching is optional and off by default | merged | You asked for reply tracking; the models warned a wrong AI summary could hide an interview, so you confirm every change |
| 13 | Menu: Today, Apply, People. Credits sits in the footer and opens the log. Learned and Account are secondary | 3-0 | The morning tasks come first |
| 14 | What jobbird learned is asked on Today when your No answers back it up | 3-0 | The mockup asked on a page you rarely open, and stored nothing |
| 15 | Admin is a separate operator page (`#admin`), not in your menu | 3-0 | Your app shouldn't show the operator console |
| 16 | Panes keep resize and `[` `]` minimise, but can't be rearranged | 2-0 | Rearranging panes is setup, not work |
| 17 | After the first run, the morning search shows "last run 7:04, 12 jobs", not a live bar | 2-0 | You don't need to watch something that finished before you woke up |
| 18 | Setup step 3 adds your own words ("small teams, no consulting") and a facts box | 1-0, no objection | Ranking needs more than three checkboxes |
| 19 | Removing a fact flags drafts that used it | 1-0, no objection | A draft shouldn't keep a fact you took back |

**Kept on purpose (the models argued to cut them, but you chose them):** sign-in (all three agreed to keep it in round 2), credits with "ask for more" (you plan to share with friends), and reply tracking.

## Data model (agreed by all three)

| Thing | Holds |
|---|---|
| Job | The posting, by its LinkedIn id |
| Ranking | Fit band, reason, run time (kept apart from the job, because it changes each run) |
| Decision | Every yes/no/later with reasons and notes, as a history |
| Application | One status, the CV and answers with their sources, and the date you confirmed applying |
| Profile | Your CV versions and facts, each fact with an id |
| Company map, Person, Outreach | Public work facts with sources; your own record of who you contacted |
| Ledger | Every charge and refund; the balance is computed from it |
| Task | Background work: queued, running, blocked, failed, cancelled, done |

## Hard-rule checks the models raised

- No fake "Submit" belongs to jobbird: the browser pane is drawn as the company's page, and only you press its button.
- Sample people and the sample CV are clearly marked as samples; the real app shows only truth-checked text and sourced facts.
- No photos of people: initials only.
