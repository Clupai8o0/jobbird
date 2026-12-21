// Today: the morning run's picks and the owner's decisions. Owned by the today screen agent.
// Decisions are append-only: each answer appends an entry, and undo removes only the entry its own step appended.
// Reason tags and a note belong to that same step, so they amend its entry rather than add one (Apply's undo reads
// "the job's entry before the last one" as the answer to go back to).
// Later lasts across days: a later job stays in the list, marked "from earlier". A no sticks.
import { CARRIED_IDS, EARLIER_DECISIONS } from "../../data/earlier";
import { SAMPLE_JOBS, SAMPLE_RANKINGS } from "../../data/jobs";
import type { Decision, JobId, ReasonKey, RunBlock, TodayOp, VerdictKind } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { taskOf } from "./work";
import { isPreview, returning } from "./auth";
import { GROUPS } from "../../data/learned";
import { jobOf } from "./jobs";

export interface TodayState {
  picks: JobId[]; // today's picks, best fit first; only the first `arrived` are in the list yet
  arrived: number;
  carried: JobId[]; // put off for later on an earlier day, still in the list after today's picks
  sel: JobId | null; // the open job
  decisions: Decision[]; // every answer ever given, oldest first
  ops: TodayOp[]; // undo stack for this visit
  again: JobId[]; // "later" jobs being gone through again
  note: boolean; // the note line is open in the footer
  noteJob: JobId | null;
  handoff: { jobId: JobId; first: boolean } | null; // a job landed on the wait screen; its sheet rises in a moment
  runBlocked: RunBlock; // why today's search didn't run
  nudged: boolean; // the first-job hint on the answer buttons was shown once
  taught: Record<JobId, number>; // the learning task that read each job's current answer
  day: string; // the local date (YYYY-MM-DD) these picks are for
  lastRun: { at: string; count: number } | null; // when the morning search last finished, and how many it picked
  confirm: { jobId: JobId; verdict: VerdictKind } | null; // asking before a yes with a CV or answers becomes no or later
  replay: boolean; // the demo's replay: the sheet starts a fresh run
}

export type TodayAction =
  | { type: "today/select"; jobId: JobId | null }
  | { type: "today/move"; step: 1 | -1 } // j/k and the arrow keys
  | { type: "today/answer"; jobId: JobId; verdict: VerdictKind; at: string }
  | { type: "today/undo" }
  | { type: "today/tag"; jobId: JobId; tag: ReasonKey; at: string }
  | { type: "today/note"; open: boolean; jobId?: JobId; text?: string; at?: string }
  | { type: "today/runBlocked"; why: RunBlock }
  | { type: "today/openHandoff" } // the landed job's sheet rises
  | { type: "today/taught"; jobIds: JobId[]; task: number } // a learning task read these answers
  | { type: "today/confirm"; jobId: JobId; verdict: VerdictKind } // ask before archiving a yes's work
  | { type: "today/cancelConfirm" }
  | { type: "today/again" } // go through the later ones
  | { type: "today/nudged" }
  | { type: "today/replayed" };

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Best fit first. The number sorts; the screen never shows it.
const SCORE: Record<JobId, number> = Object.fromEntries(SAMPLE_RANKINGS.map((r) => [r.jobId, r.score]));
const SORTED_PICKS = () => SAMPLE_JOBS.map((j) => j.id).sort((a, b) => (SCORE[b] ?? 0) - (SCORE[a] ?? 0));

// A brand-new person: today's picks, nothing from earlier, no history (the mockup's blankPerson).
const blank = (): TodayState => ({
  picks: SORTED_PICKS(),
  arrived: 0,
  carried: [],
  sel: null,
  decisions: [],
  ops: [],
  again: [],
  note: false,
  noteJob: null,
  handoff: null,
  runBlocked: "",
  nudged: false,
  taught: {},
  day: localDay(),
  lastRun: null,
  confirm: null,
  replay: false,
});

// The sample person: a few days of answers behind them, and two jobs they put off for later.
const initial = (): TodayState => ({ ...blank(), carried: [...CARRIED_IDS], decisions: [...EARLIER_DECISIONS] });

// The job's current decision: its last entry.
export function decisionOf(s: TodayState, id: JobId): Decision | null {
  for (let i = s.decisions.length - 1; i >= 0; i -= 1) {
    if (s.decisions[i].jobId === id) {
      return s.decisions[i];
    }
  }
  return null;
}

export const arrivedPicks = (s: TodayState) => s.picks.slice(0, s.arrived);
// Every row in the list: today's picks that have landed, then the ones from earlier.
export const listed = (s: TodayState) => {
  const today = arrivedPicks(s);
  return [...today, ...s.carried.filter((id) => !today.includes(id))];
};
export const isCarried = (s: TodayState, id: JobId) => s.carried.includes(id) && !arrivedPicks(s).includes(id);
export const openCount = (s: TodayState) => arrivedPicks(s).filter((id) => !decisionOf(s, id)).length;
export const verdictCount = (s: TodayState, v: VerdictKind) => listed(s).filter((id) => decisionOf(s, id)?.verdict === v).length;
export const laterIds = (s: TodayState) => listed(s).filter((id) => decisionOf(s, id)?.verdict === "later");
export const allArrived = (s: TodayState) => s.arrived >= s.picks.length;
export const lastOp = (s: TodayState): TodayOp | null => s.ops[s.ops.length - 1] ?? null;

// Answers no learning run has read yet (later doesn't teach anything).
export const unlearned = (s: TodayState) =>
  listed(s).filter((id) => {
    const v = decisionOf(s, id)?.verdict;
    return (v === "yes" || v === "no") && s.taught[id] === undefined;
  });

// The next job without a decision after `from`, wrapping round; then the later ones being gone through.
export function nextOpen(s: TodayState, from: JobId | null): JobId | null {
  const list = arrivedPicks(s);
  const at = from === null ? -1 : list.indexOf(from);
  for (let k = 1; k <= list.length; k += 1) {
    const id = list[(at + k + list.length) % list.length];
    if (!decisionOf(s, id)) {
      return id;
    }
  }
  return s.again[0] ?? null;
}

// The mockup's silent answers for the demo's "finish list" and the #empty preview: yes to the strong ones, no to
// the rest. Exported so Apply can make the matching applications when it handles demo/finish.
export function silentAnswers(s: TodayState, at: string): Decision[] {
  return s.picks.filter((id) => !decisionOf(s, id)).map((id) => ({ jobId: id, verdict: (SCORE[id] ?? 0) >= 74 ? "yes" : "no", reasons: [], note: "", at }));
}

const append = (s: TodayState, d: Decision): TodayState => ({ ...s, decisions: [...s.decisions, d] });

// Replace the job's current entry (a tag or note added to the answer just given).
function amend(s: TodayState, id: JobId, change: Partial<Decision>): TodayState {
  const i = s.decisions.map((d) => d.jobId).lastIndexOf(id);
  if (i < 0) {
    return s;
  }
  const decisions = [...s.decisions];
  decisions[i] = { ...decisions[i], ...change };
  return { ...s, decisions };
}

const LIVE = ["queued", "running"];

// A changed or undone answer is no longer what its learning task read. If that task hasn't finished, it's
// dropped for every answer it was reading (the screen cancels it); a finished one only lets go of this job.
function untaught(s: TodayState, id: JobId, root: RootState): Record<JobId, number> {
  const task = s.taught[id];
  if (task === undefined) {
    return s.taught;
  }
  const live = root.work.tasks.some((t) => t.id === task && LIVE.includes(t.status));
  return Object.fromEntries(Object.entries(s.taught).filter(([job, t]) => job !== id && !(live && t === task)));
}

const PREVIEW_ALL = ["ready", "empty", "browser", "replies", "low"];
const at704 = (day: string) => `${day}T07:04:00`;

// A new day: later jobs carry over and decided ones don't come back. Nothing has arrived yet: the day's search
// runs through startMorningRun like any other (so morning-off, credits and the admin's stop can refuse it, and it's
// charged). Jobs the owner's "stop showing" rules cover are left out.
function rollover(s: TodayState, root: RootState): TodayState {
  const day = localDay();
  if (s.day === day) {
    return s;
  }
  const stopped = new Set(root.learned.rules.filter((r) => r.stop).flatMap((r) => GROUPS.find((g) => g.key === r.group)?.companies ?? []));
  const allowed = (id: JobId) => !stopped.has(jobOf(root.jobs, id)?.company ?? "");
  const carried = [...new Set([...s.carried, ...arrivedPicks(s)])].filter((id) => decisionOf(s, id)?.verdict === "later" && allowed(id));
  const picks = SORTED_PICKS().filter((id) => !decisionOf(s, id) && !carried.includes(id) && allowed(id));
  const next: TodayState = { ...s, day, carried, picks, arrived: 0, ops: [], again: [], sel: null, runBlocked: "" };
  return { ...next, sel: nextOpen(next, null) };
}

function reduce(s: TodayState, a: AppAction, root: RootState): TodayState {
  switch (a.type) {
    case "app/boot": {
      // Preview links skip the run: every job is in and the first is open (a7 ~4720).
      const r = a.route;
      // Only a preview gets a finished run made up for it; a signed-in reload keeps the run as it was saved.
      const all = isPreview(r, a.signedIn) && (r.flags.some((f) => PREVIEW_ALL.includes(f)) || r.admin || (r.view !== null && r.view !== "today" && r.view !== "learned"));
      const calm = { ...s, note: false, noteJob: null, handoff: null, confirm: null, replay: false };
      if (r.gate === null && all) {
        const full = { ...calm, arrived: s.picks.length, sel: s.picks[0] ?? null, lastRun: { at: at704(s.day), count: s.picks.length } };
        if (r.flags.includes("empty")) {
          const at = new Date().toISOString();
          const done = { ...full, decisions: [...full.decisions, ...silentAnswers(full, at)], sel: null };
          return { ...done, taught: Object.fromEntries(listed(done).map((id) => [id, 0])) };
        }
        return full;
      }
      return a.signedIn && r.gate === null ? rollover(calm, root) : calm;
    }
    case "auth/signedIn":
      // Signed out at boot, the rollover was skipped: a returning sign-in on a new day runs it now.
      return returning(root, a.email) ? rollover(s, root) : s;
    case "nav/view":
      if (a.view === "today" && s.sel === null && openCount(s)) {
        return { ...s, sel: nextOpen(s, null), note: false, confirm: null };
      }
      return { ...s, note: false, confirm: null };
    case "work/progress": {
      // The run's third step lands jobs as its count goes up. The first one shows on the wait screen, then opens.
      const t = taskOf(root, a);
      if (t?.kind !== "run" || a.step !== 2) {
        return s;
      }
      const arrived = Math.max(s.arrived, Math.min(a.count, s.picks.length));
      if (arrived === s.arrived) {
        return s;
      }
      const landed = s.picks[s.arrived];
      if (s.sel !== null || s.handoff || root.nav.view === "learned") {
        return { ...s, arrived };
      }
      if (root.nav.view === "today" && root.auth.stage === "app") {
        return { ...s, arrived, handoff: { jobId: landed, first: s.arrived === 0 } };
      }
      return { ...s, arrived, sel: landed };
    }
    case "work/finish": {
      const t = taskOf(root, a);
      if (t?.kind !== "run") {
        return s;
      }
      const done = { ...s, arrived: s.picks.length, runBlocked: "" as RunBlock, lastRun: { at: new Date().toISOString(), count: s.picks.length } };
      if (s.sel === null && !s.handoff && s.arrived < s.picks.length && root.nav.view !== "learned") {
        return { ...done, sel: s.picks[s.arrived] };
      }
      return done;
    }
    case "work/cancel": {
      // A cancelled learning task read nothing. A cancelled run (sign-out, replay) didn't finish: the jobs that
      // landed stay, and the shell may start the run again for the rest.
      const t = taskOf(root, a);
      if (t?.kind === "run") {
        return { ...s, runBlocked: "", handoff: null };
      }
      if (t?.kind !== "learn") {
        return s;
      }
      return { ...s, taught: Object.fromEntries(Object.entries(s.taught).filter(([, id]) => id !== t.id)) };
    }
    case "today/openHandoff":
      if (!s.handoff) {
        return s;
      }
      return { ...s, handoff: null, sel: s.sel ?? s.handoff.jobId };
    case "today/select":
      return { ...s, sel: a.jobId, note: false, handoff: null, confirm: null };
    case "today/move": {
      const list = listed(s);
      if (!list.length) {
        return s;
      }
      const cur = s.sel === null ? -1 : list.indexOf(s.sel);
      const at = cur < 0 ? (a.step > 0 ? -1 : list.length) : cur;
      return { ...s, sel: list[Math.max(0, Math.min(list.length - 1, at + a.step))], note: false, handoff: null, confirm: null };
    }
    case "today/confirm":
      return { ...s, confirm: { jobId: a.jobId, verdict: a.verdict }, note: false };
    case "today/cancelConfirm":
      return { ...s, confirm: null };
    case "today/answer": {
      const prev = decisionOf(s, a.jobId);
      const base = { ...s, confirm: null, note: false, noteJob: null };
      if (prev && prev.verdict === a.verdict) {
        // Later again only means something while going back through the later ones: it moves on.
        if (a.verdict === "later" && s.again.includes(a.jobId)) {
          const op: TodayOp = { jobId: a.jobId, sel: s.sel, again: [...s.again], nav: true };
          const moved = { ...base, ops: [...s.ops, op], again: s.again.filter((x) => x !== a.jobId) };
          return { ...moved, sel: nextOpen(moved, a.jobId) };
        }
        return base;
      }
      // A changed answer keeps its note, and its reasons if it's still a no.
      const d: Decision = { jobId: a.jobId, verdict: a.verdict, reasons: a.verdict === "no" && prev ? [...prev.reasons] : [], note: prev?.note ?? "", at: a.at };
      const op: TodayOp = { jobId: a.jobId, sel: s.sel, again: [...s.again] };
      const moved = { ...append(base, d), ops: [...s.ops, op], again: s.again.filter((x) => x !== a.jobId), taught: untaught(s, a.jobId, root) };
      const wasOpen = !prev || prev.verdict === "later";
      return wasOpen ? { ...moved, sel: nextOpen(moved, a.jobId) } : moved;
    }
    case "apply/restore": {
      // Restored from Apply's archive: the job's decision is a yes again. Not an answer given in Today, so no undo
      // step; and Today's earlier undo steps for this job (and its place in their Later snapshots) are dropped, since
      // undoing them now would undo the restore.
      const prev = decisionOf(s, a.jobId);
      if (prev?.verdict === "yes") {
        return s;
      }
      const d: Decision = { jobId: a.jobId, verdict: "yes", reasons: [], note: prev?.note ?? "", at: a.at };
      return { ...append(s, d), ops: s.ops.filter((o) => o.jobId !== a.jobId).map((o) => ({ ...o, again: o.again.filter((x) => x !== a.jobId) })), again: s.again.filter((x) => x !== a.jobId), taught: untaught(s, a.jobId, root) };
    }
    case "today/undo": {
      const op = lastOp(s);
      if (!op) {
        return s;
      }
      let decisions = s.decisions;
      let taught = s.taught;
      if (!op.nav) {
        const i = s.decisions.map((d) => d.jobId).lastIndexOf(op.jobId);
        decisions = i < 0 ? s.decisions : [...s.decisions.slice(0, i), ...s.decisions.slice(i + 1)];
        taught = untaught(s, op.jobId, root);
      }
      return { ...s, decisions, taught, ops: s.ops.slice(0, -1), again: op.again, sel: op.sel, note: false, noteJob: null, confirm: null, handoff: null };
    }
    case "today/tag": {
      const d = decisionOf(s, a.jobId);
      if (!d || d.verdict !== "no") {
        return s;
      }
      return amend(s, a.jobId, { reasons: d.reasons.includes(a.tag) ? d.reasons.filter((t) => t !== a.tag) : [...d.reasons, a.tag] });
    }
    case "today/note": {
      if (a.open) {
        return { ...s, note: true, noteJob: a.jobId ?? null, confirm: null };
      }
      const id = s.noteJob;
      const d = id === null ? null : decisionOf(s, id);
      const closed = { ...s, note: false, noteJob: null };
      if (id !== null && d && a.text !== undefined && a.text.trim() !== d.note) {
        return amend(closed, id, { note: a.text.trim() });
      }
      return closed;
    }
    case "today/taught":
      return { ...s, taught: { ...s.taught, ...Object.fromEntries(a.jobIds.map((id) => [id, a.task])) } };
    case "today/again": {
      const again = laterIds(s);
      return { ...s, again, sel: again[0] ?? null, note: false, confirm: null };
    }
    case "today/runBlocked":
      return { ...s, runBlocked: a.why };
    case "today/nudged":
      return { ...s, nudged: true };
    case "today/replayed":
      return { ...s, replay: false };
    case "demo/replay":
      return { ...initial(), nudged: s.nudged, replay: true };
    case "demo/finish": {
      const at = new Date().toISOString();
      const full = { ...s, arrived: s.picks.length, runBlocked: "" as RunBlock, handoff: null, note: false, confirm: null, lastRun: s.lastRun ?? { at, count: s.picks.length } };
      return { ...full, decisions: [...full.decisions, ...silentAnswers(full, at)], ops: [], again: [], sel: null };
    }
    case "auth/setupDone":
    case "account/deleted":
      return blank();
    default:
      return s;
  }
}

function load(raw: unknown, base: TodayState): TodayState {
  const saved = raw as Partial<TodayState> | null;
  if (!saved || typeof saved !== "object" || !Array.isArray(saved.picks) || !Array.isArray(saved.decisions)) {
    return base;
  }
  return { ...base, ...saved, carried: Array.isArray(saved.carried) ? saved.carried : [], taught: saved.taught ?? {}, day: saved.day ?? base.day, lastRun: saved.lastRun ?? null };
}

export const slice: Slice<TodayState> = {
  initial,
  reduce,
  load,
  save: ({ handoff: _handoff, note: _note, noteJob: _noteJob, confirm: _confirm, replay: _replay, ...rest }) => rest,
};
