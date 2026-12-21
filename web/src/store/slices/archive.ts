// What archiving an application stops. A yes changed to no or later (or a yes undone) archives the job's application
// (apply slice); any CV, answers or fill task still working for it is cancelled (work slice) and its charge refunded
// (credits slice), so nobody pays for work on a job they no longer want. Shared here so the three slices agree.
// No slice imports: this file is read by work.ts, which apply.ts and today.ts import.
import type { Decision, JobId, Task } from "../../model/types";
import type { AppAction, RootState } from "../types";

const KINDS = ["cv", "prep", "fill"];
const LIVE = ["queued", "running", "blocked", "failed"];

const lastDecision = (decisions: Decision[], id: JobId) => [...decisions].reverse().find((d) => d.jobId === id) ?? null;
const hasActiveApp = (root: RootState, id: JobId) => root.apply.apps.some((x) => x.jobId === id && x.status !== "archived");

// The job whose application this action archives, judged on the state before it (as the apply slice's sync does).
export function archivedBy(root: RootState, a: AppAction): JobId | null {
  if (a.type === "today/answer") {
    return a.verdict !== "yes" && hasActiveApp(root, a.jobId) ? a.jobId : null;
  }
  if (a.type === "today/undo") {
    const op = root.today.ops[root.today.ops.length - 1];
    if (!op || op.nav || !hasActiveApp(root, op.jobId)) {
      return null;
    }
    const d = root.today.decisions;
    const i = d.map((x) => x.jobId).lastIndexOf(op.jobId);
    const rest = i < 0 ? d : [...d.slice(0, i), ...d.slice(i + 1)];
    return lastDecision(rest, op.jobId)?.verdict === "yes" ? null : op.jobId;
  }
  return null;
}

// The tasks that archiving stops: the cv / prep / fill work still live for that job.
export function tasksStoppedBy(root: RootState, a: AppAction): Task[] {
  const job = archivedBy(root, a);
  return job === null ? [] : root.work.tasks.filter((t) => t.jobId === job && KINDS.includes(t.kind) && LIVE.includes(t.status));
}
