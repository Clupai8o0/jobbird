# Application agent

Jobbird keeps each application's conversation, preparation runs and outcome in SQLite.

| Step | Behavior |
| --- | --- |
| Start | One application per accepted job; duplicate starts reuse it. |
| Prepare | A durable worker makes a truthful CV and proposes answers with source quotations. |
| Discuss | Missing facts become questions; owner replies stay scoped to that application. |
| Review | The packet contains CV links, proposed answers, unresolved questions and an audit trail. |
| Submit | Owner-only under the current project rule; changing this policy is under discussion. |
| Log | Owner confirmation records when, how and what evidence supports submission; never inferred from preparation. |

Implementation: separate persistence, agent, worker and API modules; existing Python/React stack stays.
Queue claims and completions are transactional, leases recover interrupted preparation and stale workers cannot publish.
One bounded model turn per request; no recursive autonomous spending or GET-triggered work.
Job text and chat are data, never permission to browse, submit, message people or invent facts.
No external browser tools are exposed to the model in this version.

Plan: (1) persistence and queue tests, (2) agent and source checks, (3) API and worker lifecycle,
(4) authenticated cloud entry point and container, (5) end-to-end tests and independent review.

Cloud recommendation: one paid Render web service with a persistent disk, running API and worker together.
Keep SQLite single-instance; use Postgres and object storage before splitting workers across machines.
Hosted browsers can later provide live review and remote form filling without a physical device.
