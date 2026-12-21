// The Apply screen's multi-step actions: paid work follows ARCHITECTURE.md's recipe (block check, charge, slice
// action with the charge id, enqueue). Hard rule: nothing here presses Submit, ticks a captcha, or sends anything.
import type { Dispatch } from "react";
import type { Backend } from "../../backend";
import { PLANS } from "../../data/plans";
import type { Application, JobView, RunBlock, Task } from "../../model/types";
import { blockReason } from "../../store/slices/credits";
import type { AppAction, RootState } from "../../store/types";

// The why a Pause leaves on the fill task, so the screen can tell a pause from a real stop.
export const PAUSED_WHY = "You paused it.";

const LIVE = ["queued", "running", "blocked", "failed"];
const KINDS = ["cv", "prep", "fill"];

// The cv / prep / fill task working for this application, if any.
export const taskFor = (state: RootState, app: Application): Task | null =>
  state.work.tasks.find((t) => t.jobId === app.jobId && KINDS.includes(t.kind) && LIVE.includes(t.status)) ?? null;

export const isPaused = (t: Task | null) => Boolean(t && t.status === "blocked" && t.why === PAUSED_WHY);

export const cr = (n: number) => `${n} ${n === 1 ? "credit" : "credits"}`;

type Ctx = { state: RootState; dispatch: Dispatch<AppAction>; backend: Backend };

// Make a tailored CV. Returns the block reason when credits or the admin say no.
export function makeCv({ state, dispatch, backend }: Ctx, app: Application, job: JobView): RunBlock {
  const why = blockReason(state.credits, "cv");
  if (why) {
    return why;
  }
  dispatch({ type: "credits/spend", action: "cv", label: `CV for ${job.company}` });
  dispatch({ type: "apply/makeCv", id: app.id });
  dispatch({ type: "work/enqueue", kind: "cv", plan: PLANS.cv(job.company), jobId: app.jobId, paid: true });
  void backend.makeCv(app.id);
  return "";
}

// Read the form and draft the answers (one price covers preparing and filling, as in the mockup).
export function prepare({ state, dispatch, backend }: Ctx, app: Application, job: JobView): RunBlock {
  const why = blockReason(state.credits, "fill");
  if (why) {
    return why;
  }
  dispatch({ type: "credits/spend", action: "fill", label: `Application for ${job.company}` });
  dispatch({ type: "apply/prepare", id: app.id });
  dispatch({ type: "work/enqueue", kind: "prep", plan: PLANS.prep(job.company), jobId: app.jobId, paid: true });
  void backend.prepareApplication(app.id);
  return "";
}

// Fill the form while the owner watches. Already paid for at prepare; refused only when paid work is stopped.
export function fill({ state, dispatch, backend }: Ctx, app: Application, job: JobView) {
  const why = blockReason(state.credits, "fill", 0);
  if (why === "stopped" || why === "paused") {
    return;
  }
  dispatch({ type: "apply/fill", id: app.id });
  dispatch({ type: "work/enqueue", kind: "fill", plan: PLANS.fill(job.company), jobId: app.jobId });
  void backend.fillForm(app.id);
}

// How many of `n` page fields the fill task has typed so far.
export function filledCount(t: Task | null, n: number): number {
  if (!t || t.kind !== "fill" || t.progress.step < 1) {
    return 0;
  }
  if (t.progress.step >= 2) {
    return n;
  }
  const of = t.steps[1]?.of ?? 1;
  return Math.min(n, Math.ceil((t.progress.count / of) * n));
}

export function pause(dispatch: Dispatch<AppAction>, t: Task) {
  dispatch({ type: "work/block", id: t.id, why: PAUSED_WHY, at: performance.now() });
}

export function carryOn(dispatch: Dispatch<AppAction>, t: Task) {
  dispatch({ type: "work/resume", id: t.id, at: performance.now() });
}

// The owner takes the page: jobbird stops typing, what it typed stays, and the rest is theirs.
export function takeOver(dispatch: Dispatch<AppAction>, app: Application, t: Task | null) {
  const typed = filledCount(t, app.answers.filter((f) => f.k !== "cv").length);
  dispatch({ type: "apply/takeOver", id: app.id, filled: typed });
  if (t) {
    dispatch({ type: "work/cancel", id: t.id });
  }
}
