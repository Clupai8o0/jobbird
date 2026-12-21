// The account page: details, CV and facts (the Profile), search prefs, privacy. Owned by the account screen agent.
// Facts are things the owner told jobbird; CVs and form answers may only use those and the CV itself.
// Two rules from the UX debate (docs/ui-flow.md #19 and the syncForms fix):
// - removing or editing a fact a draft used flags those drafts, so a draft never quietly keeps a fact taken back;
// - an account change updates draft answers that came from the account, never one the owner typed for that job.
import { SAMPLE_ACCOUNT, SAMPLE_PROFILE, previewAccount } from "../../data/account";
import { TODAY } from "../../data/credits";
import type { Account, AccountTab, Application, CvVersion, Fact, FormAnswer, Profile } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import type { ApplyState } from "./apply";

// "2 drafts used this fact." after a fact was removed or changed. `count` drafts are flagged in Apply.
export interface FactFlag {
  factId: string;
  count: number;
  removed: boolean;
}

export interface AccountState {
  account: Account;
  profile: Profile; // CV versions and facts, each with an id so drafts can record which they used
  tab: AccountTab;
  note: string; // "Saved." beside the bar
  flag: FactFlag | null;
  deleting: boolean; // the delete confirmation is open
}

export type AccountAction =
  | { type: "account/tab"; tab: AccountTab }
  // A change to the details or search prefs. Apply updates draft answers from it with draftSync() below.
  | { type: "account/patch"; patch: Partial<Account>; note?: string; extra?: string }
  | { type: "account/note"; text: string }
  | { type: "account/addCv"; file: string; id: string; day: string }
  | { type: "account/addFact"; fact: Fact }
  | { type: "account/editFact"; id: string; text: string } // Apply flags drafts that used it
  | { type: "account/removeFact"; id: string } // Apply flags drafts that used it
  | { type: "account/deleting"; on: boolean }
  | { type: "account/deleted" }; // every slice resets; storage is cleared by the store

const initial = (): AccountState => ({ account: SAMPLE_ACCOUNT(), profile: SAMPLE_PROFILE(), tab: "profile", note: "", flag: null, deleting: false });

function reduce(s: AccountState, a: AppAction, root: RootState): AccountState {
  switch (a.type) {
    case "app/boot": {
      // The #replies preview shows what Gmail watching found, so watching is on.
      const seeded = previewAccount(s.account, a.route.flags);
      const watched0 = seeded === s.account ? s : { ...s, account: seeded };
      const watched = a.route.flags.includes("replies") && !watched0.account.watchMail ? { ...watched0, account: { ...watched0.account, watchMail: true } } : watched0;
      return a.route.acTab ? { ...watched, tab: a.route.acTab, note: "", flag: null, deleting: false } : watched;
    }
    case "nav/route":
      return a.route.acTab ? { ...s, tab: a.route.acTab, note: "", flag: null, deleting: false } : s;
    case "nav/view":
      return a.view === "account" ? s : { ...s, note: "", flag: null, deleting: false };
    case "account/tab":
      return { ...s, tab: a.tab, note: "", flag: null, deleting: false };
    case "account/patch": {
      const note = a.note ?? syncNote(draftSync(root.apply, a.patch));
      return { ...s, account: { ...s.account, ...a.patch }, note: a.extra ? `${note} ${a.extra}` : note };
    }
    case "account/note":
      return { ...s, note: a.text };
    case "account/addCv":
      return { ...s, profile: { ...s.profile, cvs: [...s.profile.cvs, { id: a.id, file: a.file, addedAt: a.day, sample: false }] }, note: "New CV added. Tailored CVs you already made stay as they are." };
    case "account/addFact":
      return { ...s, profile: { ...s.profile, facts: [...s.profile.facts, a.fact], lastFact: Math.max(s.profile.lastFact ?? 0, factNo(a.fact.id)) }, note: "Fact added.", flag: null };
    case "account/editFact": {
      const count = draftsUsingFact(root.apply, a.id).length;
      const facts = s.profile.facts.map((f) => (f.id === a.id ? { ...f, text: a.text } : f));
      return { ...s, profile: { ...s.profile, facts }, note: "Fact changed.", flag: count ? { factId: a.id, count, removed: false } : null };
    }
    case "account/removeFact": {
      const count = draftsUsingFact(root.apply, a.id).length;
      const facts = s.profile.facts.filter((f) => f.id !== a.id);
      const lastFact = s.profile.facts.reduce((n, f) => Math.max(n, factNo(f.id)), s.profile.lastFact ?? 0);
      return { ...s, profile: { ...s.profile, facts, lastFact }, note: "Fact removed.", flag: count ? { factId: a.id, count, removed: true } : null };
    }
    case "account/deleting":
      return { ...s, deleting: a.on };
    case "auth/setupDone": {
      const o = a.draft;
      const account: Account = {
        ...SAMPLE_ACCOUNT(),
        method: root.auth.method,
        name: o.name.trim(),
        email: o.email.trim(),
        phone: o.phone.trim(),
        rights: o.rights,
        start: o.start.trim(),
        titles: o.titles,
        places: o.places,
        levels: o.levels,
        words: (o.words ?? "").trim(),
        helper: false,
      };
      // "Use a sample CV" brings the sample person's facts with it, so the sample CV's fact lines have a real source.
      const seeded = o.cvSample ? SAMPLE_PROFILE().facts : [];
      const told = (o.facts ?? []).filter((text) => !seeded.some((f) => f.text === text));
      const facts: Fact[] = [...seeded, ...told.map((text, i) => ({ id: `f${seeded.length + i + 1}`, text, addedAt: TODAY }))];
      const profile: Profile = { cvs: [{ id: "cv1", file: o.cvFile, addedAt: TODAY, sample: o.cvSample }], facts, lastFact: facts.length };
      return { ...s, account, profile, tab: "profile", note: "", flag: null, deleting: false };
    }
    case "account/deleted":
      return initial();
    default:
      return s;
  }
}

export const slice: Slice<AccountState> = { initial, reduce, save: (s) => ({ account: s.account, profile: s.profile, tab: s.tab }) };

// ---------- Selectors ----------

// "A" for the avatar.
export const initialOf = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

// The CV in use: the newest one.
export const currentCv = (p: Profile): CvVersion | null => p.cvs[p.cvs.length - 1] ?? null;

const factNo = (id: string) => Number(id.replace(/\D/g, "")) || 0;
// Never reused: counts past removed facts too, so an old draft never cites a new, unrelated fact.
export const nextFactId = (p: Profile) => `f${p.facts.reduce((n, f) => Math.max(n, factNo(f.id)), p.lastFact ?? 0) + 1}`;

export const nextCvId = (p: Profile) => `cv${p.cvs.length + 1}`;

// Drafts: applications still being worked on. Archived ones keep their answers as they were; applied ones are sent.
const isDraft = (app: Application) => app.status !== "archived" && app.status !== "applied";

// The drafts whose CV or answers rest on this fact.
export function draftsUsingFact(apply: ApplyState, factId: string): Application[] {
  return apply.apps.filter((app) => isDraft(app) && (app.cv?.facts.includes(factId) || app.answers.some((x) => x.source.kind === "fact" && x.source.factId === factId)));
}

// The account fields a form answer can come from, keyed like FormAnswer.k, and the answer each gives.
const FIELD_VALUE: Partial<Record<keyof Account, (a: Partial<Account>) => string>> = {
  name: (a) => a.name ?? "",
  email: (a) => a.email ?? "",
  phone: (a) => a.phone ?? "",
  rights: (a) => (a.rights === "yes" ? "Yes" : a.rights === "no" ? "No" : ""),
  start: (a) => a.start ?? "",
};

const FILLED = ["filling", "your-turn"];

export interface DraftSync {
  apps: Application[]; // every application, drafts updated; the same objects where nothing changed
  updated: number; // drafts with at least one answer changed
  kept: number; // answers the owner typed for one job, left as typed
  refill: number; // updated drafts whose form was already filled, so it needs filling again
}

// What an account change does to the drafts' answers (replaces the mockup's syncForms, which overwrote typed answers).
// Apply's reducer should handle "account/patch" with `draftSync(state, action.patch).apps`; the account page uses the
// counts for its "Updated in 3 drafts; 1 answer you typed was kept." note.
export function draftSync(apply: ApplyState, patch: Partial<Account>): DraftSync {
  const keys = (Object.keys(patch) as (keyof Account)[]).filter((k) => FIELD_VALUE[k]);
  let updated = 0;
  let kept = 0;
  let refill = 0;
  if (!keys.length) {
    return { apps: apply.apps, updated, kept, refill };
  }
  const apps = apply.apps.map((app) => {
    if (!isDraft(app) || !app.answers.length) {
      return app;
    }
    let changed = false;
    const answers = app.answers.map((x): FormAnswer => {
      const k = keys.find((key) => key === x.k);
      if (!k || x.locked) {
        return x;
      }
      if (x.source.kind === "typed") {
        kept += 1;
        return x;
      }
      const value = FIELD_VALUE[k]!(patch);
      if (value === x.value) {
        return x;
      }
      changed = true;
      // The new value came from the account, so that's its source now (never "From your CV").
      const source: FormAnswer["source"] = !value ? { kind: "none" } : { kind: "fact", factId: `account:${k}` };
      return { ...x, value, source };
    });
    if (!changed) {
      return app;
    }
    updated += 1;
    if (FILLED.includes(app.status)) {
      refill += 1;
    }
    return { ...app, answers };
  });
  return { apps, updated, kept, refill };
}

export function syncNote({ updated, kept, refill }: DraftSync): string {
  const parts: string[] = [];
  if (updated) {
    parts.push(`Updated in ${updated} ${updated === 1 ? "draft" : "drafts"}`);
  }
  if (kept) {
    parts.push(`${kept} ${kept === 1 ? "answer" : "answers"} you typed ${kept === 1 ? "was" : "were"} kept`);
  }
  if (!parts.length) {
    return "Saved.";
  }
  const line = `Saved. ${parts.join("; ")}.`;
  return refill ? `${line} Fill again so ${refill === 1 ? "it matches" : "they match"}.` : line;
}
