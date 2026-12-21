# Application backend contract

The existing React page is unchanged; its chat and review controls can call these endpoints.
All writes require JSON and retain the server's origin checks.

| Method and path | Body / result |
| --- | --- |
| `POST /api/jobs/{job_id}/application` | `{}`; idempotently starts one accepted job |
| `GET /api/applications?status=submitted` | Application summaries; omit status for all |
| `GET /api/applications/{id}` | Job, messages, packet, artifacts, runs, events, `review_digest` |
| `POST /api/applications/{id}/messages` | `{content, request_id}`; unique client request ID, minimum 8 characters |
| `POST /api/applications/{id}/retry` | `{}`; queues another preparation after failure |
| `POST /api/applications/{id}/fill` | `{review_digest, resume_label?, target_url?}`; owner approves the packet and exact remote form URL |
| `POST /api/applications/{id}/confirmation` | `{kind: "owner_confirmation" or "receipt_reference", reference, occurred_at}` |
| `GET /api/application-history` | Imported notes, source path, digest, status quote and explicit unverified attribution |

Poll application detail while `queued` or `preparing`; GET never starts paid work.
`needs_input` means questions remain; `ready_for_review` means a preparation packet is available.
Neither status claims a complete or submitted form; `filled_fields` identifies only fields actually filled.
API returns 409 for concurrent chat, stale review approval and retrying an active run.
The owner records submission with a nonempty reference and a past timestamp including timezone.
Submission confirmations are owner reports, never independently verified receipts.

Each explicit conversation turn can make one planning call; initial preparation also invokes the existing
CV generator (including its single repair attempt). Model calls can repeat after a worker crash, at most
three lease attempts per run. Provider errors need an explicit retry. Browser fills never auto-replay.
Each planning prompt is limited to 150,000 characters; this queue does not add an LLM currency cap,
and the existing monthly cap covers Apify only.

Answers must copy their source quotation verbatim; their relevance and missing qualifiers still need owner review.
Only this application's owner messages are evidence, never assistant statements or job descriptions.
The model has no shell, navigation, arbitrary tool, submission or networking action.

Remote filling requires `uv sync --extra browser` and `JOBBIRD_BROWSER_CDP_URL` configured privately.
The owner opens exactly one tab matching the stored application URL (path and query included), signs in, and shares its exact
field labels through chat. Approve the packet with its current digest before filling.
After an employer redirect, pass the exact new URL as `target_url`; it must remain on the stored employer origin.
Failed fills can be re-approved after inspecting the browser, without another paid planning turn.
Only labelled text, textarea, select and PDF file controls are supported; custom widgets, checkboxes,
radio groups, login, page navigation and CAPTCHA need owner intervention in the browser's live view.
It cannot discover or navigate a full multi-page application by itself. A fill failure can leave some
fields changed: inspect the live view before re-preparing and approving another fill.
Completed CV generation is checkpointed before planning, so a planner failure does not discard it.
