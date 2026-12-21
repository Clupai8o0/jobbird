// Background work: durable tasks, one running at a time like the real server's single worker thread. Owned by the
// shell, which runs the queue (shell/useTaskRunner.ts) and shows the cards in the side menu (shell/TaskCards.tsx).
// Screens start work with `work/enqueue` and react to `work/progress` / `work/finish` in their own slice.
import type { Plan } from "../../data/plans";
import type { JobId, Task, TaskKind, TaskStatus } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { draftSync } from "./account";
import { tasksStoppedBy } from "./archive";
import { lastChargeId } from "./credits";

export interface WorkState {
  tasks: Task[]; // queue order; the first queued or running one is worked on. Done/cancelled ones leave the list
  nextId: number;
  log: string; // the side menu's last line when nothing runs ("Morning run finished at 7:04.")
}

export type WorkAction =
  // paid: dispatched straight after credits/spend, so the task remembers that charge (refunded if it's cancelled).
  | { type: "work/enqueue"; kind: TaskKind; plan: Plan; jobId?: JobId; arg?: string; paid?: boolean }
  | { type: "work/start"; id: number; at: number }
  | { type: "work/progress"; id: number; step: number; count: number }
  | { type: "work/stepText"; id: number; step: number; t: string } // e.g. "Reading your 7 answers" as more arrive
  | { type: "work/finish"; id: number }
  | { type: "work/fail"; id: number; why: string }
  // waiting on the owner or on credits. `at` (performance.now()) is a pause: the time run so far is kept
  | { type: "work/block"; id: number; why: string; at?: number }
  // a blocked or failed task goes back in the queue. With `at`, a paused task carries on where it stopped
  | { type: "work/resume"; id: number; at?: number }
  | { type: "work/cancel"; id: number } // work nobody needs any more (a job was un-saved)
  | { type: "work/remove"; id: number }; // a done or cancelled card leaves the menu

const initial = (): WorkState => ({ tasks: [], nextId: 1, log: "Morning run finished at 7:04." });

const patch = (s: WorkState, id: number, change: Partial<Task>): WorkState => ({
  ...s,
  tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...change } : t)),
});

function reduce(s: WorkState, a: AppAction, root: RootState): WorkState {
  switch (a.type) {
    case "work/enqueue": {
      const task: Task = {
        id: s.nextId,
        kind: a.kind,
        jobId: a.jobId,
        arg: a.arg ?? "",
        ...a.plan,
        status: "queued",
        why: "",
        progress: { step: -1, count: 0 },
        startedAt: null,
        cost: a.paid ? lastChargeId(root.credits) : null,
      };
      return { ...s, tasks: [...s.tasks, task], nextId: s.nextId + 1 };
    }
    case "work/start": {
      // A task that was paused carries on from where it stopped: its clock is set back by the time it had run.
      const t = s.tasks.find((x) => x.id === a.id);
      if (t && t.ran !== undefined) {
        return patch(s, a.id, { status: "running", startedAt: a.at - t.ran, ran: undefined });
      }
      return patch(s, a.id, { status: "running", startedAt: a.at, progress: { step: 0, count: 0 } });
    }
    case "work/progress":
      return patch(s, a.id, { progress: { step: a.step, count: a.count } });
    case "work/stepText": {
      const t = s.tasks.find((x) => x.id === a.id);
      if (!t) {
        return s;
      }
      return patch(s, a.id, { steps: t.steps.map((st, i) => (i === a.step ? { ...st, t: a.t } : st)) });
    }
    case "work/finish": {
      const t = s.tasks.find((x) => x.id === a.id);
      if (!t) {
        return s;
      }
      const last = t.steps.length - 1;
      return { ...patch(s, a.id, { status: "done", progress: { step: last, count: t.steps[last].of ?? 0 } }), log: t.done };
    }
    case "work/fail":
      return patch(s, a.id, { status: "failed", why: a.why });
    case "work/block": {
      const t = s.tasks.find((x) => x.id === a.id);
      const ran = t && t.status === "running" && t.startedAt !== null && a.at !== undefined ? Math.max(0, a.at - t.startedAt) : undefined;
      return patch(s, a.id, { status: "blocked", why: a.why, ran });
    }
    case "work/resume": {
      const t = s.tasks.find((x) => x.id === a.id);
      if (t && t.status === "blocked" && t.ran !== undefined) {
        // Carry on from the same point. It waits in the queue, keeping its progress, so a task that started while it
        // was paused finishes first; work/start then sets its clock back by the time it had already run.
        return patch(s, a.id, { status: "queued", why: "", startedAt: null });
      }
      return patch(s, a.id, { status: "queued", why: "", startedAt: null, progress: { step: -1, count: 0 }, ran: undefined });
    }
    case "work/cancel":
      return patch(s, a.id, { status: "cancelled" });
    case "today/answer":
    case "today/undo": {
      // Archiving an application stops the work still going for it (credits refunds the charge).
      const stop = new Set(tasksStoppedBy(root, a).map((t) => t.id));
      return stop.size ? { ...s, tasks: s.tasks.map((t) => (stop.has(t.id) ? { ...t, status: "cancelled" as const } : t)) } : s;
    }
    case "account/patch": {
      // An account change that blanks an answer a running fill needs stops that fill (the apply slice sends it back
      // to "a question needs you"). Fills are paid for at prepare, so nothing is refunded.
      const before = root.apply.apps;
      const blanked = draftSync(root.apply, a.patch)
        .apps.filter((x, i) => x !== before[i] && x.status === "filling" && x.answers.some((f) => f.source.kind === "none" && !f.value.trim()))
        .map((x) => x.jobId);
      const stop = s.tasks.filter((t) => t.kind === "fill" && t.jobId !== undefined && blanked.includes(t.jobId) && LIVE.includes(t.status)).map((t) => t.id);
      return stop.length ? { ...s, tasks: s.tasks.map((t) => (stop.includes(t.id) ? { ...t, status: "cancelled" as const } : t)) } : s;
    }
    case "work/remove":
      return { ...s, tasks: s.tasks.filter((t) => t.id !== a.id) };
    case "auth/signedOut":
    case "account/deleted":
      return { ...s, tasks: [] };
    default:
      return s;
  }
}

// Tasks are durable: unfinished ones are saved, and one that was running starts again from the top after a reload.
function load(raw: unknown, base: WorkState): WorkState {
  const saved = raw as Partial<WorkState> | null;
  if (!saved || !Array.isArray(saved.tasks)) {
    return base;
  }
  const tasks = saved.tasks.map((t) => (t.status === "running" ? { ...t, status: "queued" as const, startedAt: null, progress: { step: -1, count: 0 } } : t));
  return { tasks, nextId: typeof saved.nextId === "number" ? saved.nextId : base.nextId, log: typeof saved.log === "string" ? saved.log : base.log };
}

const LIVE: TaskStatus[] = ["queued", "running", "blocked", "failed"];

export const slice: Slice<WorkState> = {
  initial,
  reduce,
  load,
  save: (s) => ({ ...s, tasks: s.tasks.filter((t) => LIVE.includes(t.status)) }),
};

// The id the next `work/enqueue` will get, for a slice that wants to remember which task works on what.
export const nextTaskId = (root: RootState) => root.work.nextId;

// The task a work/* action is about, as it was before the action.
export function taskOf(root: RootState, a: AppAction): Task | null {
  if ("id" in a && a.type.startsWith("work/")) {
    return root.work.tasks.find((t) => t.id === a.id) ?? null;
  }
  return null;
}

// The task the runner works on now: the first queued or running one.
// One task runs at a time: a running one stays the head until it ends, then the first queued one.
export const headTask = (s: WorkState): Task | null => s.tasks.find((t) => t.status === "running") ?? s.tasks.find((t) => t.status === "queued") ?? null;

// Is work of this kind (for this job or thing) queued or running?
export const isRunning = (root: RootState, kind: TaskKind, key?: string) =>
  root.work.tasks.some((t) => t.kind === kind && (key === undefined || t.jobId === key || t.arg === key) && (t.status === "queued" || t.status === "running"));

// How far through its whole plan a task is, 0-1, for the flight line and progress bars.
export function progressOf(t: Task, now: number): number {
  if (t.status === "done") {
    return 1;
  }
  if (t.startedAt === null) {
    return 0;
  }
  const total = t.steps.reduce((sum, s) => sum + s.ms, 0);
  return Math.min(1, Math.max(0, (now - t.startedAt) / total));
}
