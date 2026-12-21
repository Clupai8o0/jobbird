// What jobbird has learned from the answers, the rules the owner set, and the question it asks. Owned by the
// learned screen agent. The today screen starts learning runs (work/enqueue kind "learn"); this slice adds the
// noticed line when one runs, and raises the "stop showing X?" question once enough No answers back it.
// A rule is the owner's own answer to that question. Undoing it doesn't ask again until a new No backs it.
import { ASK_AT, GROUPS, LEANS, type Group } from "../../data/learned";
import { NOTICED } from "../../data/today";
import type { JobId } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { jobOf } from "./jobs";
import { decisionOf, lastOp, type TodayState } from "./today";
import { taskOf } from "./work";

export interface Evidence {
  no: number;
  of: number; // yes and no answers about the group
  noIds: JobId[];
  yesIds: JobId[];
}

export interface LearnRule {
  id: string;
  group: string; // Group.key
  stop: boolean; // true: stop showing them; false: keep them
  evidence: Evidence; // what backed the question when the owner answered
  at: string; // ISO time
}

export interface LearnedState {
  noticed: string[];
  newNoticed: string; // the line the last learning run added, drawn in as new
  learnedNew: boolean; // "New" beside Learned in the menu
  question: boolean; // a "stop showing X?" question is waiting (shown on Today and Learned)
  asking: string; // Group.key the question is about
  addedBy: Record<number, string>; // learning task id -> the line it added, so undoing its answers can take it back
  rules: LearnRule[];
  newRule: string; // LearnRule.id just added, drawn in as new
  quiet: Record<string, number>; // Group.key -> No count when a rule was undone; ask again only past it
}

export type LearnedAction = { type: "learned/answerQuestion"; stop: boolean; at?: string } | { type: "learned/undoRule"; id: string };

const initial = (): LearnedState => ({ noticed: NOTICED.slice(0, 3), newNoticed: "", learnedNew: false, question: false, asking: "", addedBy: {}, rules: [], newRule: "", quiet: {} });

export const groupOf = (key: string): Group | undefined => GROUPS.find((g) => g.key === key);

// Every job's current answer about a group's companies.
export function evidenceFor(root: Pick<RootState, "today" | "jobs">, group: Group): Evidence {
  const ids = [...new Set(root.today.decisions.map((d) => d.jobId))];
  const ev: Evidence = { no: 0, of: 0, noIds: [], yesIds: [] };
  for (const id of ids) {
    const job = jobOf(root.jobs, id);
    const v = decisionOf(root.today, id)?.verdict;
    if (!job || !group.companies.includes(job.company) || (v !== "yes" && v !== "no")) {
      continue;
    }
    ev.of += 1;
    if (v === "no") {
      ev.no += 1;
      ev.noIds.push(id);
    } else {
      ev.yesIds.push(id);
    }
  }
  return ev;
}

// The group a question should be asked about now, or "".
function due(s: LearnedState, root: Pick<RootState, "today" | "jobs">): string {
  for (const g of GROUPS) {
    if (s.rules.some((r) => r.group === g.key)) {
      continue;
    }
    const ev = evidenceFor(root, g);
    if (ev.no >= ASK_AT.no && ev.no / ev.of >= ASK_AT.share && ev.no > (s.quiet[g.key] ?? -1)) {
      return g.key;
    }
  }
  return "";
}

const ask = (s: LearnedState, root: RootState): LearnedState => {
  if (root.auth.fresh && !root.today.decisions.length) {
    return s;
  }
  const key = due(s, root);
  return key ? { ...s, question: true, asking: key } : s;
};

// Which learning task read a job's answer, when changing or undoing that answer should take the task's line back.
function dropLine(s: LearnedState, t: TodayState, jobId: JobId, root: RootState): LearnedState {
  const task = t.taught[jobId];
  if (task === undefined || s.addedBy[task] === undefined) {
    return s;
  }
  const live = root.work.tasks.some((x) => x.id === task && (x.status === "queued" || x.status === "running"));
  const others = Object.entries(t.taught).some(([id, k]) => id !== jobId && k === task);
  if (!live && others) {
    return s;
  }
  const line = s.addedBy[task];
  const addedBy = { ...s.addedBy };
  delete addedBy[task];
  return { ...s, noticed: s.noticed.filter((x) => x !== line), newNoticed: s.newNoticed === line ? "" : s.newNoticed, learnedNew: false, addedBy };
}

function reduce(s: LearnedState, a: AppAction, root: RootState): LearnedState {
  switch (a.type) {
    case "app/boot": {
      const r = a.route;
      const previewAll = r.gate === null && (r.flags.length > 0 || r.admin || (r.view !== null && r.view !== "today" && r.view !== "learned"));
      return previewAll ? ask({ ...s, newNoticed: "", newRule: "" }, root) : { ...s, newNoticed: "", newRule: "" };
    }
    case "nav/view":
      return a.view === "learned" ? { ...s, learnedNew: false } : { ...s, newRule: "" };
    case "work/progress": {
      // A learning run adds its line once "Updating what it has learned" is done (the mockup's addNoticed).
      const t = taskOf(root, a);
      if (t?.kind !== "learn" || a.step < 2 || s.addedBy[t.id] !== undefined) {
        return s;
      }
      const next = NOTICED.find((line) => !s.noticed.includes(line));
      if (!next) {
        return s;
      }
      return { ...s, noticed: [...s.noticed, next], newNoticed: next, learnedNew: root.nav.view !== "learned", addedBy: { ...s.addedBy, [t.id]: next } };
    }
    case "work/cancel": {
      const t = taskOf(root, a);
      if (t?.kind !== "learn" || s.addedBy[t.id] === undefined) {
        return s;
      }
      const line = s.addedBy[t.id];
      const addedBy = { ...s.addedBy };
      delete addedBy[t.id];
      return { ...s, noticed: s.noticed.filter((x) => x !== line), newNoticed: "", learnedNew: false, addedBy };
    }
    case "work/finish": {
      // The run and each learning run look at the answers again.
      const t = taskOf(root, a);
      return t?.kind === "run" || t?.kind === "learn" ? ask(s, root) : s;
    }
    case "today/answer": {
      const prev = decisionOf(root.today, a.jobId);
      return prev && prev.verdict !== a.verdict ? dropLine(s, root.today, a.jobId, root) : s;
    }
    case "apply/restore": {
      // A no restored to yes from Apply's archive: what was learned from that no goes, as for a changed answer.
      const prev = decisionOf(root.today, a.jobId);
      return prev && prev.verdict !== "yes" ? dropLine(s, root.today, a.jobId, root) : s;
    }
    case "today/undo": {
      const op = lastOp(root.today);
      return op && !op.nav ? dropLine(s, root.today, op.jobId, root) : s;
    }
    case "learned/answerQuestion": {
      const g = groupOf(s.asking);
      if (!s.question || !g) {
        return { ...s, question: false };
      }
      const rule: LearnRule = { id: `${g.key}-${s.rules.length + 1}-${Date.now()}`, group: g.key, stop: a.stop, evidence: evidenceFor(root, g), at: a.at ?? new Date().toISOString() };
      return { ...s, question: false, asking: "", rules: [...s.rules, rule], newRule: rule.id };
    }
    case "learned/undoRule": {
      const rule = s.rules.find((r) => r.id === a.id);
      if (!rule) {
        return s;
      }
      const g = groupOf(rule.group);
      const no = g ? evidenceFor(root, g).no : 0;
      return { ...s, rules: s.rules.filter((r) => r.id !== a.id), quiet: { ...s.quiet, [rule.group]: no }, newRule: "" };
    }
    case "demo/replay":
      return { ...s, noticed: NOTICED.slice(0, 3), newNoticed: "", learnedNew: false, question: false, asking: "", addedBy: {} };
    case "auth/setupDone":
    case "account/deleted":
      return { ...initial(), noticed: [] };
    default:
      return s;
  }
}

export const slice: Slice<LearnedState> = {
  initial,
  reduce,
  load: (raw, base) => (raw && typeof raw === "object" ? { ...base, ...(raw as Partial<LearnedState>), newNoticed: "", newRule: "" } : base),
};

// What backs each noticed line: the owner's yes and no answers about jobs it describes.
export function leanEvidence(root: Pick<RootState, "today" | "jobs">, line: string): { yes: JobId[]; no: JobId[]; setup: string } {
  const lean = LEANS.find((l) => l.line === line);
  const ids = [...new Set(root.today.decisions.map((d) => d.jobId))];
  const yes: JobId[] = [];
  const no: JobId[] = [];
  for (const id of ids) {
    const job = jobOf(root.jobs, id);
    const v = decisionOf(root.today, id)?.verdict;
    if (!job || !lean?.test(job)) {
      continue;
    }
    if (v === "yes") {
      yes.push(id);
    } else if (v === "no") {
      no.push(id);
    }
  }
  return { yes, no, setup: lean?.setup ?? "" };
}
