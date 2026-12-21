# web/src map

The app is a port of `docs/ui-directions/a7-field-guide.html` (the mockup). There's no server yet: the data is local samples, and the actions are simulated.

## Folders

| Folder | Holds | Who edits it |
| --- | --- | --- |
| `styles/fieldguide.css` | The mockup's CSS, verbatim (a7 lines 8-824) | Only the shell. Screens add their own CSS file in their folder if needed |
| `app.css` | The wren beside the name | Shell |
| `model/types.ts` | Data types, each with a note on why it exists | Add fields freely and keep them JSON |
| `data/` | Sample data (jobs JSON, reasons, people, credits ledger, run plans) | The screen that owns the data |
| `store/` | The state: `index.tsx` (provider, `useApp`, save and load), `selectors.ts`, `slices/*.ts` | One slice file per owner (see below) |
| `backend/` | The `Backend` interface and `mockBackend` | Shell |
| `shell/` | Frame, side menu, panes, handles, keys, routes, work queue | Shell only |
| `screens/<name>/index.tsx` | One folder per screen. Currently a placeholder | That screen's agent |
| `ui/` | `Icon`, `Logo`, `Placeholder` | Add new files; don't change what's there |

## Data model (decided by the model debate; this overrides the mockup's `S`)

| Record | Rule |
| --- | --- |
| `Job` | Keyed by its LinkedIn id, never an array index. A snapshot of the ad; no decisions on it |
| `Ranking` | Kept apart from the job: `band` (strong, possible, wildcard), `reason`, `ranAt`. `score` only sorts; the UI shows the band, never the number |
| `Decision` | Append-only per job: `{jobId, verdict yes\|no\|later, reasons, note, at}`. The current verdict is the last entry. `later` replaces skip and lasts across days; `no` sticks. Tags and notes append a new entry |
| `Application` | Kept apart from the Decision. One `status` (no-cv ... your-turn, applied, archived) plus an `events` log. Yes to no archives it and keeps the CV and answers. `appliedAt` comes only from the owner's own confirmation. Each answer has a `source` (CV line, fact id, typed, or none) |
| `Profile` | CV versions plus facts, each with an id, so a draft records which facts it used (`Application.cv.facts`) |
| `Person`, `Outreach` | Public work facts only, no photo. Each talking point cites a fact. Outreach is the owner's own dated record (who, when, note), not a "reached" flag |
| `LedgerRow` | Append-only (`refundOf` for refunds). The only source of a balance; no balance is stored anywhere |
| `Task` | Durable background work: `{id, kind, jobId?, status queued\|running\|blocked\|failed\|cancelled\|done, progress, cost}`. Unfinished tasks are saved and requeued after a reload |
| `Layout` | Widths and minimised panes only. No pane reordering |

Nav: Today, Apply and People are the main items. Learned, and Credits with its balance, sit at the foot of the menu above the account. Admin isn't in the student menu: you reach it through the demo role switch (the `#demo` row now; the account screen should add one, as the mockup does). In the CSS, a `later` row still uses the mockup's `skip` names (`data-st=skip`, `data-ans=skip`).

## Slices: one file each, every reducer sees every action

| Slice | Owner | Notes |
| --- | --- | --- |
| `nav`, `layout`, `work` | shell | Views, pane widths and rails, the task queue |
| `jobs` | today | Job snapshots and Rankings by LinkedIn id; Apply and People read it |
| `auth`, `account` | gate/account | `account` holds the Profile (CV versions, facts) |
| `today` | today | Picks (job ids) and the append-only Decision history |
| `learned` | learned | Reacts to `learn` tasks |
| `apply` | apply | Already creates an Application on a yes and archives it on no, later or undo |
| `people` | people | Company maps plus the owner's Outreach log |
| `credits` | credits | Also holds the admin money actions (`admin/rule`, `admin/grant`...) |
| `admin` | admin | View state only |

- Each slice exports its state type, `XAction` union, `initial`, `reduce(state, action, root)` and `slice` (`save` and `load` are optional).
- **Adding an action:** add it to your slice's action union and handle it in your own reducer. `store/types.ts` already unions every slice's actions. To react to another screen's action, handle that action type in your own reducer; `root` is the whole state from before the action. Never edit another slice's file.
- Saving: localStorage key `jobbird-app-v1`. Use `save` to drop fields that shouldn't persist.

## Paid work (CV, fill, people, search)

1. Call `blockReason(state.credits, action)`. If it returns a reason, show it and stop.
2. Dispatch `credits/spend {action, label}`. The credits reducer gives the row its id, so no two rows share one.
3. Straight after, dispatch your slice's action; its reducer records the charge with `lastChargeId(root.credits)`, so a dropped job can be refunded with `credits/refund {id}`. A refund appends a row with `refundOf`; it never deletes one, and a charge is refunded once at most.
4. Dispatch `work/enqueue {kind, plan: PLANS.x(...), jobId?, arg?, paid: true}`: the task records the same charge.

`useTaskRunner` (mock only) then plays the task as `work/start`, `work/progress {step, count}`, `work/finish`. Your reducer reacts to these with `taskOf(root, action)`. A task can also be blocked or failed (`work/block`, `work/fail` with a plain `why`), resumed, or cancelled.

`shell/commands.ts startMorningRun` follows this recipe.

## Hooks for screens

| Hook | Use |
| --- | --- |
| `useApp()` | `{state, dispatch}` |
| `useScreenKeys((e, typing) => bool)` | Call it from your Sheet only. Return true when you used the key. The shell already handles `[` `]`, the handles, Cmd/Ctrl/Alt and the account view. Arrow up/down inside `.read` or `.learned` should scroll the page, not move the list (a7 2400) |
| `useBodyData({...})` | Sets `body[data-*]` flags the CSS reads (`foot`, `noting`, `wild`, `asked`, `blocked`...). The shell already sets `auth role view detail sidemin listmin low newlearn idle tab demo` |
| `useBackend()` | The server seam. Call it where the real app would call the server; the reducers still simulate the result. It has no submit method, on purpose |

## Panes

`shell/screens.ts` maps each view to its parts:

- `ListHead` and `List` go in the list pane. Only today, saved and people have these.
- `Sheet` goes in `main.sheet`, which is remounted on every view change.
- Admin uses `screens/admin` `Main`.
- The gate uses `screens/gate` `SignIn` and `Setup`. Each renders its whole `.gate`.

## Routes (hash)

| Hash | Opens |
| --- | --- |
| `#today #saved #people #learned #credits` | That view, both ways: the hash follows the view |
| `#account=profile\|cv\|search\|privacy` | Account on that tab |
| `#admin` | The admin side |
| `#signin`, `#welcome` | Sign-in, or setup step 1 |
| `#ready #empty #browser #replies #low #out #demo` | Preview seeds; they can be combined (`#saved&low`). A view hash opened while signed out is also a preview. Previews load sample data, never save, and keep their hash |

## Where each screen is in the mockup (a7-field-guide.html)

| Screen | HTML | JS |
| --- | --- | --- |
| Today | 896-934, 968-1001 | Render, answers, undo, notes 1290-1490 and 1929-2125; learning 1845-1893; handoff and run 1572-1650 |
| Apply | 873-895 | 2774-3105 |
| People | 935 | 2446-2592 |
| Credits | 937-955, 1003-1014 | 2593-2773, 3106-3136 |
| Learned | 959-967, 1015-1021 | 1845-1893 |
| Admin | 1029-1046 | 3137-3315 |
| Gate, setup, account | 876-881, 936, 1002 | 3888-4670 |
| Keys, actions | | 2363-2445, 3851-3863; 2223-2362, 3590-3850 |

The CSS is all in `fieldguide.css`. Search it for your view's classes.
