// Credits: the ledger, the price rules, allowances and the admin's money controls. Owned by the credits screen
// agent; the admin screen reads it and dispatches its admin/* money actions here (listed below), so the admin agent
// doesn't edit this file. The ledger is the only source of truth: every balance and total is a sum over it.
import { FIXED, ME, SEED_ALLOWANCE, SEED_CAP, SEED_REQUESTS, SEED_RULES, TODAY, USERS, grantRow, refillRow, seedLedger } from "../../data/credits";
import type { AppUser, CreditRequest, CreditRules, LedgerRow, RunBlock, WorkAction as Paid } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { tasksStoppedBy } from "./archive";
import { taskOf } from "./work";

export interface CreditsState {
  ledger: LedgerRow[];
  nextId: number; // id for the next ledger row
  rules: CreditRules;
  allowance: number; // credits each person gets at the next refill (this month's refill is already a ledger row)
  cap: number; // dollars a month the whole server may spend, fixed costs included
  users: AppUser[];
  requests: CreditRequest[]; // waiting for the admin; answered ones move to `answers`
  answers: (CreditRequest & { approved: boolean; answered: string })[]; // so the asker sees what happened
  stopAll: boolean; // the admin paused every paid action
  morning: boolean; // the owner's morning search is on
}

export type CreditsAction =
  // The reducer gives the row its id. The action dispatched straight after it (apply/makeCv, people/find,
  // work/enqueue with paid) records that id with lastChargeId(root.credits).
  | { type: "credits/spend"; action: Paid; label: string; credits?: number }
  | { type: "credits/refund"; id: number; label?: string } // appends a row giving charge `id` back
  | { type: "credits/ask"; amount?: number; why?: string } // ask the admin for more (default 50, no reason)
  | { type: "credits/cancelAsk" } // take back a request nobody has answered
  | { type: "credits/morning"; on: boolean }
  | { type: "credits/useUp"; keep: number } // the mock's "use up credits" (#low keeps 1, #out keeps 0)
  // Admin money controls:
  | { type: "admin/rule"; action: Paid; credits: number }
  | { type: "admin/allowance"; credits: number }
  | { type: "admin/cap"; usd: number }
  | { type: "admin/grant"; user: string; credits: number }
  | { type: "admin/request"; user: string; approve: boolean }
  | { type: "admin/userStatus"; user: string; status: AppUser["status"] }
  | { type: "admin/stopAll"; on: boolean };

const initial = (): CreditsState => {
  const ledger = seedLedger();
  return {
    ledger,
    nextId: ledger.length,
    rules: { ...SEED_RULES },
    allowance: SEED_ALLOWANCE,
    cap: SEED_CAP,
    users: USERS.map((u) => ({ ...u })),
    requests: SEED_REQUESTS.map((r) => ({ ...r })),
    answers: [],
    stopAll: false,
    morning: true,
  };
};

// Ids are only ever handed out here, so no two rows share one.
const add = (s: CreditsState, row: Omit<LedgerRow, "id">): CreditsState => ({
  ...s,
  ledger: [...s.ledger, { ...row, id: s.nextId }],
  nextId: s.nextId + 1,
});

function useUp(s: CreditsState, keep: number): CreditsState {
  const left = leftFor(s, ME);
  if (left <= keep) {
    return s;
  }
  return add(s, { day: TODAY, user: ME, action: "search", label: "Mock: used up credits", credits: left - keep, apify: 0, anthropic: 0, mock: true });
}

function reduce(s: CreditsState, a: AppAction, root: RootState): CreditsState {
  switch (a.type) {
    case "app/boot": {
      const f = a.route.flags;
      return f.includes("out") ? useUp(s, 0) : f.includes("low") ? useUp(s, 1) : s;
    }
    case "demo/useUp":
      return useUp(s, 0);
    case "credits/spend": {
      const credits = a.credits ?? s.rules[a.action];
      const apify = a.action === "search" ? 0.034 : a.action === "people" ? 0.04 : 0;
      const anthropic = a.action === "search" ? 0.006 : a.action === "cv" ? 0.12 : 0.01;
      return add(s, { day: TODAY, user: ME, action: a.action, label: a.label, credits, apify, anthropic });
    }
    case "credits/refund": {
      // The ledger is append-only: a refund is a new row pointing at the charge. Money already spent stays spent.
      // Only a charge can be refunded (not a refund or a credit given), and only once.
      const entry = s.ledger.find((r) => r.id === a.id && r.refundOf === undefined && !r.kind);
      if (!entry || s.ledger.some((r) => r.refundOf === a.id)) {
        return s;
      }
      return add(s, { day: TODAY, user: entry.user, action: entry.action, label: a.label ?? "Refund: job removed", credits: -entry.credits, apify: 0, anthropic: 0, refundOf: entry.id });
    }
    case "credits/ask": {
      if (s.requests.some((r) => r.user === ME)) {
        return s;
      }
      const why = a.why?.trim() || "No reason given.";
      return { ...s, requests: [...s.requests, { user: ME, amount: a.amount ?? 50, why, day: TODAY }], answers: s.answers.filter((x) => x.user !== ME) };
    }
    case "credits/cancelAsk":
      return { ...s, requests: s.requests.filter((r) => r.user !== ME) };
    case "work/cancel": {
      // Work nobody needs any more gives its credits back as a new row. Refunding twice is a no-op.
      const t = taskOf(root, a);
      return t && t.cost !== null ? reduce(s, { type: "credits/refund", id: t.cost, label: `Refund: ${t.title} stopped` }, root) : s;
    }
    case "today/answer":
    case "today/undo":
      // An archived application's unfinished work gives its credits back, like any other stopped task.
      return tasksStoppedBy(root, a).reduce((acc, t) => (t.cost !== null ? reduce(acc, { type: "credits/refund", id: t.cost, label: `Refund: ${t.title} stopped` }, root) : acc), s);
    case "credits/morning":
      return { ...s, morning: a.on };
    case "credits/useUp":
      return useUp(s, a.keep);
    case "admin/rule":
      return { ...s, rules: { ...s.rules, [a.action]: a.credits } };
    case "admin/allowance":
      return { ...s, allowance: a.credits };
    case "admin/cap":
      return { ...s, cap: a.usd };
    case "admin/grant":
      return add(s, grantRow(a.user, TODAY, a.credits, "Extra credits from jobbird"));
    case "admin/request": {
      const req = s.requests.find((r) => r.user === a.user);
      if (!req) {
        return s;
      }
      const rest = { ...s, requests: s.requests.filter((r) => r !== req), answers: [...s.answers.filter((x) => x.user !== a.user), { ...req, approved: a.approve, answered: TODAY }] };
      return a.approve ? add(rest, grantRow(a.user, TODAY, req.amount, "Extra credits you asked for")) : rest;
    }
    case "admin/userStatus":
      return { ...s, users: s.users.map((u) => (u.id === a.user ? { ...u, status: a.status } : u)) };
    case "admin/stopAll":
      return { ...s, stopAll: a.on };
    case "auth/setupDone":
    case "account/deleted": {
      // A brand-new person (a mock reset, not a real ledger edit): their rows and requests go, everyone else's stay,
      // and they start with this month's credits.
      const fresh = {
        ...s,
        ledger: s.ledger.filter((r) => r.user !== ME),
        requests: s.requests.filter((r) => r.user !== ME),
        answers: s.answers.filter((r) => r.user !== ME),
        users: s.users.map((u) => (u.id === ME ? { ...u, status: "active" as const } : u)),
        morning: true,
      };
      return add(fresh, refillRow(ME, TODAY, s.allowance));
    }
    default:
      return s;
  }
}

// A save from before the refill rows existed would read as zero credits: start that one fresh.
function load(raw: unknown, base: CreditsState): CreditsState {
  const saved = raw as Partial<CreditsState> | null;
  if (!saved || !Array.isArray(saved.ledger) || !saved.ledger.some((r) => r.kind === "refill")) {
    return base;
  }
  const { bonus: _old, ...rest } = saved as Partial<CreditsState> & { bonus?: unknown };
  const ledger = saved.ledger;
  const nextId = Math.max(typeof saved.nextId === "number" ? saved.nextId : 0, ...ledger.map((r) => r.id + 1));
  return { ...base, ...rest, ledger, nextId, answers: Array.isArray(saved.answers) ? saved.answers : [] };
}

export const slice: Slice<CreditsState> = { initial, reduce, load };

// ---------- Selectors (sums over the ledger) ----------

export const realRows = (s: CreditsState) => s.ledger.filter((r) => !r.mock);
export const workRows = (rows: LedgerRow[]) => rows.filter((r) => !r.kind); // charges and refunds, not credits given
export const costOfRow = (r: LedgerRow) => r.apify + r.anthropic;
const sum = (rows: LedgerRow[]) => rows.reduce((n, r) => n + r.credits, 0);
// Credits used (net of refunds) and credits given (refill and grants) this cycle, both sums over the ledger.
export const usedBy = (s: CreditsState, id: string) => sum(workRows(s.ledger.filter((r) => r.user === id)));
export const limitOf = (s: CreditsState, id: string) => -sum(s.ledger.filter((r) => r.user === id && r.kind));
export const leftFor = (s: CreditsState, id: string) => Math.max(0, limitOf(s, id) - usedBy(s, id));
export const myRows = (s: CreditsState) => s.ledger.filter((r) => r.user === ME);
export const myRequest = (s: CreditsState) => s.requests.find((r) => r.user === ME) ?? null;
export const myAnswer = (s: CreditsState) => s.answers.find((r) => r.user === ME) ?? null;
export const costBy = (s: CreditsState, id: string) => s.ledger.filter((r) => r.user === id).reduce((sum, r) => sum + costOfRow(r), 0);
export const fixedCosts = () => FIXED.reduce((sum, f) => sum + f.usd, 0);
export const spentThisMonth = (s: CreditsState) => realRows(s).reduce((sum, r) => sum + costOfRow(r), 0);
export const overCap = (s: CreditsState) => spentThisMonth(s) + fixedCosts() >= s.cap;

// Why a paid action can't run now, or "" if it can. Check this before dispatching credits/spend.
export function blockReason(s: CreditsState, action: Paid, price?: number): RunBlock {
  if (s.stopAll || overCap(s)) {
    return "stopped";
  }
  if (s.users.find((u) => u.id === ME)?.status === "paused") {
    return "paused";
  }
  return leftFor(s, ME) < (price ?? s.rules[action]) ? "short" : "";
}

// The charge the last credits/spend made, for the action dispatched straight after it to remember.
export function lastChargeId(s: CreditsState): number | null {
  for (let i = s.ledger.length - 1; i >= 0; i -= 1) {
    const r = s.ledger[i];
    if (r.user === ME && !r.kind && r.refundOf === undefined && !r.mock) {
      return r.id;
    }
  }
  return null;
}

// Ten or fewer left: the menu's count, the meter and the low line turn red (the mockup's body[data-low]).
export const isLow = (s: CreditsState) => leftFor(s, ME) <= 10;
