// Apply: yeses on their way to an application (CV, answers, the filled form, the outcome). Owned by the apply screen.
// Hard rule: jobbird never submits. `appliedAt` is set only from the owner's own "yes, it went through", after they
// pressed Submit on the company's page themselves or said they applied by hand. No action here presses anything.
// A yes changed to no archives its application; the CV and answers are kept, never deleted, and it can be restored.
// Chat never changes an answer: it leaves a proposal on that answer, and only the owner's Accept applies it.
import { REPLY_SAMPLES, answersFor, sampleCvFacts, gotReply, newApplication, seedApplications } from "../../data/apply";
import { previewAccount } from "../../data/account";
import { TODAY } from "../../data/credits";
import type { Application, ApplicationStatus, ApplyTab, Fact, FormAnswer, JobId, OutcomeResult, Reply } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { jobOf } from "./jobs";
import { draftSync, draftsUsingFact } from "./account";
import { decisionOf, silentAnswers } from "./today";
import { taskOf } from "./work";
import { lastChargeId } from "./credits";

export interface ApplyState {
  apps: Application[]; // newest first, archived ones included
  sel: string | null; // Application.id open in the sheet (may be archived)
  tab: ApplyTab;
  editing: string | null; // FormAnswer.k being edited
  sources: boolean; // "Show sources" on the CV
  flash: string; // one line for the next-step bar ("Answers changed. Fill the form again so it matches.")
}

export type ApplyAction =
  | { type: "apply/select"; id: string }
  | { type: "apply/move"; step: 1 | -1 }
  | { type: "apply/tab"; tab: ApplyTab }
  | { type: "apply/edit"; k: string | null }
  | { type: "apply/sources"; on: boolean }
  | { type: "apply/makeCv"; id: string } // straight after credits/spend (its charge is recorded); work/enqueue "cv" follows
  | { type: "apply/ownCv"; id: string; file: string | null } // use the owner's own file, or go back to tailored
  | { type: "apply/prepare"; id: string } // straight after credits/spend; work/enqueue "prep" follows
  | { type: "apply/setAnswer"; id: string; k: string; value: string } // the owner typed it
  | { type: "apply/chat"; id: string; text: string } // the agent replies and may leave a proposal
  | { type: "apply/proposal"; id: string; k: string; accept: boolean }
  | { type: "apply/fill"; id: string } // work/enqueue "fill" follows
  | { type: "apply/takeOver"; id: string; filled: number } // the owner takes the page; work/cancel follows
  | { type: "apply/pageType"; id: string; k: string; value: string } // typed on the company's page by the owner
  | { type: "apply/captcha"; id: string; done: boolean } // the owner's own tick, never jobbird's
  | { type: "apply/pageCv"; id: string } // the owner attaches the CV on the page after taking over
  | { type: "apply/pressed"; id: string } // the owner's own (trusted) press of the page's Submit
  | { type: "apply/opened"; id: string } // the owner opened the job in a new window; asks nothing
  | { type: "apply/submittedThere"; id: string } // "I submitted it there": asks to confirm
  | { type: "apply/selfApplied"; id: string } // "I applied myself": asks to confirm
  | { type: "apply/confirm"; id: string; yes: boolean; at: string } // "Did it go through?"
  | { type: "apply/unapply"; id: string }
  | { type: "apply/result"; id: string; result: OutcomeResult }
  | { type: "apply/followUp"; id: string; date: string }
  | { type: "apply/reply"; id: string; replyId: string; accept: boolean } // confirm or dismiss an email's suggestion
  | { type: "apply/demoReply"; id: string }
  | { type: "apply/reviewed"; id: string } // the owner checked a draft flagged by a fact change
  | { type: "apply/restore"; id: string; jobId: JobId; at: string }; // "Restore to Apply": a yes again, no undo step in Today

const blank = { editing: null, flash: "" };

const initial = (): ApplyState => ({ apps: seedApplications(), sel: "a-4467849689", tab: "job", sources: false, ...blank });

// ---------- Selectors ----------

// The ones shown in the main list, and the archived group under it.
export const activeApps = (s: ApplyState) => s.apps.filter((a) => a.status !== "archived");
export const archivedApps = (s: ApplyState) => s.apps.filter((a) => a.status === "archived");
// The list order j/k moves through: active first, then archived.
export const listOrder = (s: ApplyState) => [...activeApps(s), ...archivedApps(s)];
export const selectedApp = (s: ApplyState) => s.apps.find((a) => a.id === s.sel) ?? null;
export const appForJob = (s: ApplyState, jobId: JobId) => s.apps.find((a) => a.jobId === jobId) ?? null;

// The status that counts for the steps: an archived application keeps where it had got to.
export const stageOf = (app: Application): ApplicationStatus => (app.status === "archived" ? (app.held ?? beforeArchive(app)) : app.status);

const AFTER_CV: ApplicationStatus[] = ["cv-ready", "drafting-answers", "needs-you", "ready-to-fill", "filling", "your-turn", "applied"];
const ANSWERED: ApplicationStatus[] = ["needs-you", "ready-to-fill", "filling", "your-turn", "applied"];
export const hasCv = (app: Application) => Boolean(app.ownCv) || AFTER_CV.includes(stageOf(app));
export const hasAnswers = (app: Application) => ANSWERED.includes(stageOf(app)) && app.answers.length > 0;
export const pendingProposals = (app: Application) => app.answers.filter((f) => f.proposal !== undefined);
export const unanswered = (app: Application) => app.answers.filter((f) => f.source.kind === "none" && !f.value.trim());

// Move an application to a new status, logging it.
export function withStatus(app: Application, status: ApplicationStatus, at: string, note: string): Application {
  return { ...app, status, events: [...app.events, { at, status, note }] };
}

// The status before it was archived, for when the yes comes back.
function beforeArchive(app: Application): ApplicationStatus {
  for (let i = app.events.length - 1; i >= 0; i -= 1) {
    if (app.events[i].status !== "archived") {
      return app.events[i].status;
    }
  }
  return "no-cv";
}

const FORM: ApplicationStatus[] = ["drafting-answers", "needs-you", "ready-to-fill"];
const BROWSER: ApplicationStatus[] = ["filling", "your-turn"];

// The tab an application opens on: as far along as it has got (the mockup's tabFor).
export function tabFor(app: Application | null): ApplyTab {
  if (!app) {
    return "job";
  }
  const st = stageOf(app);
  if (st === "applied") {
    return "replies";
  }
  if (BROWSER.includes(st)) {
    return "browser";
  }
  if (FORM.includes(st)) {
    return "form";
  }
  return st === "no-cv" && !app.ownCv ? "job" : "cv";
}

// "2026-11-06" seven days on.
export function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---------- Helpers ----------

function reselect(s: ApplyState): ApplyState {
  const keep = s.apps.find((a) => a.id === s.sel && a.status !== "archived");
  if (keep) {
    return s;
  }
  const first = activeApps(s)[0] ?? null;
  return { ...s, sel: first?.id ?? null, tab: tabFor(first), ...blank };
}

// The fact ids a CV and its answers rest on (account fields, "account:phone", aren't facts).
function usedFactIds(x: Application): string[] {
  const ids = [...(x.cv?.facts ?? []), ...x.answers.flatMap((f) => (f.source.kind === "fact" ? [f.source.factId] : []))];
  return [...new Set(ids)].filter((id) => !id.includes(":"));
}

// Copy the facts it used, and the CV's name and contact line, as they are now, for an application being applied or
// archived. An applied application keeps the copy from when it was applied: archiving it later never replaces it.
function freeze(x: Application, root: RootState): Application {
  if (x.status === "applied" && x.frozenFacts) {
    return x;
  }
  const ids = usedFactIds(x);
  const { name, email, phone } = root.account.account;
  return { ...x, frozenFacts: root.account.profile.facts.filter((f) => ids.includes(f.id)).map((f) => ({ ...f })), frozenHeader: { name, email, phone } };
}

// Readiness follows the answers: a filled-in gap makes it ready, a cleared one asks again. A fill running when an
// answer is cleared stops (the work slice cancels its task; a fill is paid for at prepare, so there's no refund).
function ready(x: Application, why: string): Application {
  const missing = unanswered(x).length > 0;
  if (x.status === "your-turn") {
    const back = moveTo(x, missing ? "needs-you" : "ready-to-fill", why);
    return { ...back, opened: false, page: {}, pageCv: false, sent: false, confirming: null, tookOver: false };
  }
  if (x.status === "filling" && missing) {
    return { ...moveTo(x, "needs-you", `${why}: a question needs you`), page: {}, pageCv: false };
  }
  if (x.status === "needs-you" && !missing) {
    return moveTo(x, "ready-to-fill", "Every question answered");
  }
  if (x.status === "ready-to-fill" && missing) {
    return moveTo(x, "needs-you", `${why}: a question needs you`);
  }
  return x;
}

// Make the job's application match whether its current decision is yes.
// A restored draft is checked again, like a live draft would have been: a fact removed or changed while it was
// archived gets it flagged, and answers that came from the account take the account's details as they are now.
function revalidate(x: Application, root: RootState): Application {
  // An applied one was already sent: it keeps the CV it was sent with, and there is nothing to recheck.
  if (x.status === "applied") {
    return x;
  }
  const facts = root.account.profile.facts;
  const ids = usedFactIds(x);
  const removed = ids.some((id) => !facts.some((f) => f.id === id));
  const was = (id: string): Fact | undefined => x.frozenFacts?.find((f) => f.id === id);
  const edited = ids.some((id) => {
    const now = facts.find((f) => f.id === id);
    const then = was(id);
    return Boolean(now && then && now.text !== then.text);
  });
  const why = removed ? "This draft used a fact you removed while it was archived. Check it." : edited ? "This draft used a fact you changed while it was archived. Check it." : "";
  const flagged = why ? { ...x, needsReview: why, frozenFacts: undefined, frozenHeader: undefined } : { ...x, frozenFacts: undefined, frozenHeader: undefined };
  const synced = draftSync({ apps: [flagged] } as ApplyState, root.account.account).apps[0];
  return synced === flagged ? flagged : ready(synced, "Your details changed while it was archived");
}

function sync(s: ApplyState, jobId: JobId, yes: boolean, at: string, root?: RootState): ApplyState {
  const app = appForJob(s, jobId);
  let apps = s.apps;
  if (yes && !app) {
    apps = [newApplication(jobId, at), ...apps];
  } else if (yes && app?.status === "archived") {
    apps = apps.map((x) => {
      if (x !== app) {
        return x;
      }
      const back = { ...withStatus(x, stageOf(x), at, "You said yes again"), held: undefined };
      return root ? revalidate(back, root) : back;
    });
    // A restore from the archived group keeps it open.
    if (s.sel === app.id) {
      return { ...s, apps };
    }
  } else if (!yes && app && app.status !== "archived") {
    apps = apps.map((x) => (x === app ? { ...withStatus(stopWork(root ? freeze(x, root) : x, at), "archived", at, "You changed your answer"), held: undefined } : x));
  }
  return apps === s.apps ? s : reselect({ ...s, apps });
}

// Archiving cancels any CV, answers or fill still working (work and credits slices), so the application is put
// back where it would be after a Stop: restoring it then doesn't show work that is no longer running.
function stopWork(x: Application, at: string): Application {
  switch (x.status) {
    case "drafting-cv":
      return { ...withStatus(x, x.ownCv ? "cv-ready" : "no-cv", at, "CV stopped: archived"), cvCharge: null };
    case "drafting-answers":
      return { ...withStatus(x, "cv-ready", at, "Answers stopped: archived"), formCharge: null };
    case "filling":
      return { ...withStatus(x, "ready-to-fill", at, "Filling stopped: archived"), page: {} };
    default:
      return x;
  }
}

const patchApp = (s: ApplyState, id: string, fn: (a: Application) => Application): ApplyState => ({
  ...s,
  apps: s.apps.map((a) => (a.id === id ? fn(a) : a)),
});

// A status change that respects archiving: an archived application only moves the status it will come back to.
function moveTo(app: Application, status: ApplicationStatus, note: string): Application {
  const at = new Date().toISOString();
  if (app.status === "archived") {
    return { ...app, held: status, events: [...app.events.slice(0, -1), { at, status, note }, app.events[app.events.length - 1]] };
  }
  return withStatus(app, status, at, note);
}

// After answers change: drafted answers become ready once nothing is missing; a filled page has to be filled again.
function afterAnswerChange(app: Application): [Application, string] {
  const st = stageOf(app);
  if (st === "needs-you" && !unanswered(app).length) {
    return [moveTo(app, "ready-to-fill", "Every question answered"), ""];
  }
  if (st === "your-turn") {
    const back = { ...moveTo(app, "ready-to-fill", "Answers changed after filling"), opened: false, page: {}, pageCv: false, sent: false, confirming: null, tookOver: false };
    return [back, "Answers changed. Fill the form again so it matches."];
  }
  return [app, ""];
}

function setValue(answers: FormAnswer[], k: string, value: string): FormAnswer[] {
  return answers.map((f) => (f.k === k ? { ...f, value, source: { kind: "typed" }, proposal: undefined } : f));
}

const cap = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x);

// The mock agent (the mockup's askAgent). It can only use the CV, the facts and what the owner tells it, and it
// only ever proposes: the answer changes when the owner presses Accept.
function agentReply(app: Application, text: string): { reply: string; k?: string; value?: string } {
  const t = text.toLowerCase().trim();
  const unsure = /\b(?:not|don't|dont|unsure|maybe|might|whether|if|perhaps|probably|unless|or)\b|n't\b/.test(t);
  const start = unsure ? null : t.match(/\b(?:can\s+)?start\s+(?:in|on|from)\s+(.+?)[.!]?$/);
  const phone = t.match(/\b(?:mobile|phone)(?:\s+number)?\s+is\s+([+0-9][0-9 ]{6,})/);
  if (!app.answers.length) {
    return { reply: "There are no answers yet. Once jobbird has read the form, I can suggest changes to them." };
  }
  if (/\bpython\b/.test(t) && /\b2 years\b/.test(t) && !/\b\d+\s*years\b.*\b\d+\s*years\b/.test(t)) {
    return { reply: "Your CV already says Python, 2 years, so that answer stays." };
  }
  if (/python|years|experience|lead|led|managed|kubernetes|aws/.test(t)) {
    return { reply: "I can't claim that. Your CV doesn't back it. Add it to your facts first, then I can use it." };
  }
  if (unsure && /\bstart\b/.test(t)) {
    return { reply: "That doesn't sound settled, so I left the answer as it was. Tell me the date when you know it." };
  }
  if (start) {
    const value = cap(start[1].trim());
    return { reply: `Change "When can you start?" to "${value}"? Accept or dismiss it on that answer.`, k: "start", value };
  }
  if (phone) {
    const value = phone[1].trim();
    return { reply: `Change "Mobile" to "${value}"? Accept or dismiss it on that answer.`, k: "phone", value };
  }
  return { reply: "Mock only: the real agent would suggest a change here. It can only use your CV, your facts and what you tell it." };
}

// The app a cv / prep / fill task works for.
function appOfTask(s: ApplyState, root: RootState, a: AppAction): Application | null {
  const t = taskOf(root, a);
  if (!t || !t.jobId || !["cv", "prep", "fill"].includes(t.kind)) {
    return null;
  }
  return appForJob(s, t.jobId);
}

function companyOf(root: RootState, app: Application) {
  return jobOf(root.jobs, app.jobId)?.company ?? "the company";
}

// What the page holds once everything is typed in.
const pageOf = (answers: FormAnswer[]) => Object.fromEntries(answers.filter((f) => f.k !== "cv").map((f) => [f.k, f.value]));

// The "it arrived" email plus nothing else, when watching is on.
const watchReplies = (root: RootState, app: Application, watch: boolean): Reply[] =>
  watch && app.appliedAt ? [gotReply(companyOf(root, app), TODAY)] : [];

// ---------- Reducer ----------

// An archived application is frozen until Restore, and an applied one keeps the CV and answers it was sent with.
// Replies still arrive for an applied one. A CV can't be swapped while work runs on it.
const CV_EDITS = ["apply/ownCv", "apply/makeCv", "apply/prepare", "apply/setAnswer", "apply/chat", "apply/proposal"];
const REPLY_EDITS = ["apply/reply", "apply/demoReply", "apply/result", "apply/followUp"];
const BUSY: ApplicationStatus[] = ["drafting-cv", "drafting-answers", "filling"];
function frozen(s: ApplyState, a: AppAction): boolean {
  const id = "id" in a && typeof a.id === "string" ? a.id : null;
  const app = id ? s.apps.find((x) => x.id === id) : undefined;
  if (!app) {
    return false;
  }
  if (CV_EDITS.includes(a.type)) {
    return app.status === "archived" || app.status === "applied" || (a.type === "apply/ownCv" && BUSY.includes(app.status));
  }
  return REPLY_EDITS.includes(a.type) && app.status === "archived";
}

function reduce(s: ApplyState, a: AppAction, root: RootState): ApplyState {
  if (frozen(s, a)) {
    return s;
  }
  switch (a.type) {
    case "app/boot":
      return boot(s, a.route.flags, root);
    case "nav/view":
      return a.view === "saved" ? reselect({ ...s, tab: s.sel ? s.tab : tabFor(selectedApp(s)), ...blank }) : s;
    case "apply/select": {
      const app = s.apps.find((x) => x.id === a.id) ?? null;
      return { ...s, sel: a.id, tab: tabFor(app), ...blank };
    }
    case "apply/move": {
      const list = listOrder(s);
      if (!list.length) {
        return s;
      }
      const at = list.findIndex((x) => x.id === s.sel);
      const app = list[Math.max(0, Math.min(list.length - 1, at + a.step))];
      return { ...s, sel: app.id, tab: tabFor(app), ...blank };
    }
    case "apply/tab":
      return { ...s, tab: a.tab, editing: null };
    case "apply/edit":
      return { ...s, editing: a.k };
    case "apply/sources":
      return { ...s, sources: a.on };
    case "apply/makeCv":
      return { ...patchApp(s, a.id, (x) => ({ ...moveTo(x, "drafting-cv", "Making a tailored CV"), cvCharge: lastChargeId(root.credits) })), tab: s.sel === a.id ? "cv" : s.tab, flash: "" };
    case "apply/ownCv":
      return patchApp(s, a.id, (x) => {
        if (a.file) {
          const st = stageOf(x);
          const moved = st === "no-cv" || st === "cv-stopped" ? moveTo(x, "cv-ready", `Using your own CV: ${a.file}`) : x;
          return { ...moved, ownCv: a.file, answers: x.answers.map((f) => (f.k === "cv" ? { ...f, value: a.file! } : f)) };
        }
        if (!x.cv) {
          // No CV at all now: back to no-cv. The answers are kept, but the CV answer no longer names a file, and a
          // filled page is dropped (it had that file attached).
          const back = stageOf(x) === "no-cv" ? x : moveTo(x, "no-cv", "Stopped using your own CV");
          const answers = x.answers.map((f) => (f.k === "cv" ? { ...f, value: "" } : f));
          return { ...back, ownCv: undefined, answers, page: {}, pageCv: false, opened: false, sent: false, confirming: null, tookOver: false };
        }
        const tailored = `${root.account.account.name.replace(/\s+/g, "-")}-${companyOf(root, x).split(" ")[0]}.pdf`;
        return { ...x, ownCv: undefined, answers: x.answers.map((f) => (f.k === "cv" ? { ...f, value: tailored } : f)) };
      });
    case "apply/prepare":
      return { ...patchApp(s, a.id, (x) => ({ ...moveTo(x, "drafting-answers", "Reading the form"), formCharge: lastChargeId(root.credits) })), tab: s.sel === a.id ? "form" : s.tab };
    case "apply/setAnswer": {
      const value = a.value.trim();
      if (!value) {
        return s;
      }
      let flash = "";
      const next = patchApp(s, a.id, (x) => {
        const [app, say] = afterAnswerChange({ ...x, answers: setValue(x.answers, a.k, value) });
        flash = say;
        return app;
      });
      return { ...next, editing: null, flash };
    }
    case "apply/chat": {
      const text = a.text.trim();
      if (!text) {
        return s;
      }
      return patchApp(s, a.id, (x) => {
        const r = agentReply(x, text);
        const answers = r.k && r.value !== undefined ? x.answers.map((f) => (f.k === r.k ? { ...f, proposal: r.value } : f)) : x.answers;
        return { ...x, answers, chat: [...x.chat, { who: "you", text }, { who: "jobbird", text: r.reply }] };
      });
    }
    case "apply/proposal": {
      let flash = "";
      const next = patchApp(s, a.id, (x) => {
        const f = x.answers.find((y) => y.k === a.k);
        if (!f || f.proposal === undefined) {
          return x;
        }
        if (!a.accept) {
          return { ...x, answers: x.answers.map((y) => (y.k === a.k ? { ...y, proposal: undefined } : y)) };
        }
        const [app, say] = afterAnswerChange({ ...x, answers: setValue(x.answers, a.k, f.proposal) });
        flash = say;
        return app;
      });
      // An editor left open on that answer would save its older draft over the accepted one, so it closes.
      const closed = a.accept && s.sel === a.id && s.editing === a.k;
      return { ...next, flash, editing: closed ? null : next.editing };
    }
    case "apply/fill":
      return {
        ...patchApp(s, a.id, (x) => ({ ...moveTo(x, "filling", "jobbird is filling the form"), page: {}, pageCv: false, opened: false, sent: false, confirming: null, tookOver: false })),
        tab: s.sel === a.id ? "browser" : s.tab,
        editing: null,
        flash: "",
      };
    case "apply/takeOver":
      return patchApp(s, a.id, (x) => {
        // What jobbird had typed stays as typed, even if an answer was changed while it was paused.
        const typed = x.answers.filter((f) => f.k !== "cv").slice(0, a.filled);
        const page = Object.fromEntries(typed.map((f) => [f.k, x.page?.[f.k] ?? f.value]));
        return { ...moveTo(x, "your-turn", "You took over the form"), page, pageCv: false, tookOver: true, captcha: x.captcha };
      });
    case "apply/pageType":
      return patchApp(s, a.id, (x) => {
        const page = { ...(x.page ?? {}), [a.k]: a.value };
        const value = a.value.trim();
        // A cleared field clears the answer too: the record never keeps a value the page no longer has.
        const answers = x.answers.map((f): FormAnswer => (f.k !== a.k ? f : value ? { ...f, value, source: { kind: "typed" }, proposal: undefined } : { ...f, value: "", source: { kind: "none" }, proposal: undefined }));
        return { ...x, page, answers };
      });
    case "apply/pageCv":
      return patchApp(s, a.id, (x) => ({ ...x, pageCv: true }));
    case "apply/captcha":
      return patchApp(s, a.id, (x) => ({ ...x, captcha: !a.done }));
    case "apply/pressed":
      return patchApp(s, a.id, (x) => (stageOf(x) === "your-turn" && !x.captcha ? { ...x, sent: true, confirming: "pressed" } : x));
    case "apply/opened":
      // Opening the job is only looking: it asks nothing. "I submitted it there" asks.
      return patchApp(s, a.id, (x) => ({ ...x, opened: true }));
    case "apply/submittedThere":
      return patchApp(s, a.id, (x) => (stageOf(x) === "your-turn" && x.opened ? { ...x, confirming: "opened" } : x));
    case "apply/selfApplied":
      return patchApp(s, a.id, (x) => (stageOf(x) === "applied" ? x : { ...x, confirming: "self" }));
    case "apply/confirm": {
      if (!a.yes) {
        return patchApp(s, a.id, (x) => ({ ...x, confirming: null, sent: false }));
      }
      const watch = root.account.account.watchMail;
      const next = patchApp(s, a.id, (x) => {
        const how = x.confirming === "self" ? "You said you applied yourself" : "You confirmed it went through";
        const done = { ...moveTo(freeze(x, root), "applied", how), appliedAt: a.at, confirming: null, result: "waiting" as const, followUp: addDays(a.at, 7) };
        return { ...done, replies: watchReplies(root, done, watch) };
      });
      return { ...next, tab: s.sel === a.id ? "replies" : s.tab, editing: null, flash: "" };
    }
    case "apply/unapply":
      return patchApp(s, a.id, (x) => {
        const back: ApplicationStatus = x.answers.length && x.page && Object.keys(x.page).length ? "your-turn" : x.answers.length ? "ready-to-fill" : hasCv(x) ? "cv-ready" : "no-cv";
        return { ...moveTo(x, back, "Not applied after all"), appliedAt: null, opened: false, sent: false, confirming: null, replies: [], result: undefined, followUp: undefined, frozenFacts: undefined, frozenHeader: undefined };
      });
    case "apply/result":
      return patchApp(s, a.id, (x) => ({ ...x, result: a.result }));
    case "apply/followUp":
      return patchApp(s, a.id, (x) => ({ ...x, followUp: a.date }));
    case "apply/reply":
      return patchApp(s, a.id, (x) => {
        const r = x.replies.find((y) => y.id === a.replyId);
        if (!r || !r.suggest || r.handled) {
          return x;
        }
        const replies = x.replies.map((y) => (y === r ? { ...y, handled: a.accept ? ("set" as const) : ("dismissed" as const) } : y));
        return { ...x, replies, result: a.accept ? r.suggest : x.result };
      });
    case "apply/demoReply":
      return patchApp(s, a.id, (x) => {
        const samples = REPLY_SAMPLES(companyOf(root, x));
        const next = samples.find((r) => !x.replies.some((y) => y.id === r.id));
        return next && x.appliedAt ? { ...x, replies: [...x.replies, { ...next, day: TODAY }] } : x;
      });
    case "account/patch": {
      // Profile changes update draft answers (never one the owner typed). A filled form whose answers changed goes
      // back to "check your answers" so it's filled again to match.
      const before = s.apps;
      let apps = draftSync(s, a.patch).apps.map((x, i) => (x !== before[i] ? ready(x, "Your details changed") : x));
      let flash = s.flash;
      if (apps.some((x, i) => x !== before[i] && before[i].status === "your-turn")) {
        flash = "Your details changed. Fill the form again so it matches.";
      } else if (apps.some((x, i) => before[i].status === "filling" && x.status === "needs-you")) {
        flash = "Your details changed and left a question blank, so filling stopped.";
      }
      // Turning Gmail watching on shows what it found; off forgets it.
      if (a.patch.watchMail !== undefined && a.patch.watchMail !== root.account.account.watchMail) {
        const watch = a.patch.watchMail;
        apps = apps.map((x) => (x.appliedAt ? { ...x, replies: watchReplies(root, x, watch) } : x));
      }
      return apps.every((x, i) => x === before[i]) ? s : { ...s, apps, flash };
    }
    case "account/editFact":
    case "account/removeFact": {
      const hit = new Set(draftsUsingFact(s, a.id).map((x) => x.id));
      if (!hit.size) {
        return s;
      }
      const why = a.type === "account/removeFact" ? "This draft used a fact you removed. Check it." : "This draft used a fact you changed. Check it.";
      return { ...s, apps: s.apps.map((x) => (hit.has(x.id) ? { ...x, needsReview: why } : x)) };
    }
    case "apply/reviewed":
      return patchApp(s, a.id, (x) => ({ ...x, needsReview: undefined }));
    case "demo/finish":
      return silentAnswers(root.today, new Date().toISOString()).reduce((acc, d) => sync(acc, d.jobId, d.verdict === "yes", d.at), s);
    case "work/finish": {
      const app = appOfTask(s, root, a);
      const t = taskOf(root, a);
      if (!app || !t) {
        return s;
      }
      return patchApp(s, app.id, (x) => finishTask(x, t.kind, root));
    }
    case "work/block":
    case "work/resume": {
      // A paused fill keeps what it had typed on the page; answers changed meanwhile are typed when it carries on.
      const app = appOfTask(s, root, a);
      const t = taskOf(root, a);
      // Only the first block takes the copy: a second one must not pick up answers changed during the pause.
      if (!app || t?.kind !== "fill" || stageOf(app) !== "filling" || (a.type === "work/block" && t.status !== "running")) {
        return s;
      }
      return patchApp(s, app.id, (x) => ({ ...x, page: a.type === "work/block" ? pageOf(x.answers) : {} }));
    }
    case "work/cancel": {
      const app = appOfTask(s, root, a);
      const t = taskOf(root, a);
      if (!app || !t) {
        return s;
      }
      const st = stageOf(app);
      if (t.kind === "cv" && st === "drafting-cv") {
        return patchApp(s, app.id, (x) => ({ ...moveTo(x, x.ownCv ? "cv-ready" : "no-cv", "CV stopped before it finished"), cvCharge: null }));
      }
      if (t.kind === "prep" && st === "drafting-answers") {
        return patchApp(s, app.id, (x) => ({ ...moveTo(x, "cv-ready", "Answers stopped before they finished"), formCharge: null }));
      }
      if (t.kind === "fill" && st === "filling") {
        return patchApp(s, app.id, (x) => ({ ...moveTo(x, "ready-to-fill", "Filling stopped"), page: {} }));
      }
      return s;
    }
    case "today/answer":
      return sync(s, a.jobId, a.verdict === "yes", a.at, root);
    case "apply/restore":
      return sync(s, a.jobId, true, a.at, root);
    case "today/undo": {
      // After the undo the job's decision is the one before the undone entry.
      const op = root.today.ops[root.today.ops.length - 1];
      if (!op || op.nav) {
        return s;
      }
      const t = root.today;
      const i = t.decisions.map((d) => d.jobId).lastIndexOf(op.jobId);
      const rest = { ...t, decisions: i < 0 ? t.decisions : [...t.decisions.slice(0, i), ...t.decisions.slice(i + 1)] };
      return sync(s, op.jobId, decisionOf(rest, op.jobId)?.verdict === "yes", new Date().toISOString(), root);
    }
    case "auth/setupDone":
    case "account/deleted":
      return { apps: [], sel: null, tab: "job", sources: false, ...blank };
    default:
      return s;
  }
}

function finishTask(x: Application, kind: string, root: RootState): Application {
  const st = stageOf(x);
  const company = companyOf(root, x);
  if (kind === "cv" && st === "drafting-cv") {
    const profile = root.account.profile;
    const version = profile.cvs[profile.cvs.length - 1]?.id ?? "cv1";
    const facts = sampleCvFacts(profile.facts);
    return { ...moveTo(x, "cv-ready", "CV ready"), cv: { version, facts }, needsReview: undefined };
  }
  if (kind === "prep" && st === "drafting-answers") {
    const answers = answersFor(root.account.account, root.account.profile, company, x.ownCv ?? "");
    const missing = answers.some((f) => f.source.kind === "none" && !f.value.trim());
    return { ...moveTo(x, missing ? "needs-you" : "ready-to-fill", missing ? "jobbird has questions for you" : "Answers drafted"), answers };
  }
  if (kind === "fill" && st === "filling") {
    const job = jobOf(root.jobs, x.jobId);
    return { ...moveTo(x, "your-turn", "Form filled. Your turn"), page: pageOf(x.answers), pageCv: true, captcha: !(job && job.easy), opened: false, sent: false };
  }
  return x;
}

// Preview links: #browser opens a filled form waiting on the owner; #replies one they applied to.
function boot(s: ApplyState, flags: string[], root: RootState): ApplyState {
  // The #empty preview answers every pick silently (today slice); the yeses land here.
  if (flags.includes("empty")) {
    return silentAnswers(root.today, new Date().toISOString()).reduce((acc, d) => sync(acc, d.jobId, d.verdict === "yes", d.at), s);
  }
  if (!flags.includes("browser") && !flags.includes("replies")) {
    return s;
  }
  const first = s.apps[0];
  if (!first) {
    return s;
  }
  const company = companyOf(root, first);
  // The same start date the account slice gives the preview person, with its real source.
  const answers = answersFor(previewAccount(root.account.account, flags), root.account.profile, company, "");
  let app: Application = { ...withStatus(first, "your-turn", first.events[0].at, "Form filled. Your turn"), cv: first.cv ?? { version: "cv1", facts: ["f1"] }, answers, page: pageOf(answers), pageCv: true, captcha: true };
  let tab: ApplyTab = "browser";
  if (flags.includes("replies")) {
    const at = "2026-11-04T10:00:00+11:00";
    app = { ...withStatus(freeze(app, root), "applied", at, "You confirmed it went through"), captcha: false, sent: true, appliedAt: at, result: "waiting", followUp: addDays(at, 7) };
    app.replies = [gotReply(company, "4 Nov"), { ...REPLY_SAMPLES(company)[0], day: "5 Nov" }];
    tab = "replies";
  }
  return { ...s, apps: [app, ...s.apps.slice(1)], sel: app.id, tab, ...blank };
}

export const slice: Slice<ApplyState> = {
  initial,
  reduce,
  save: (s) => ({ apps: s.apps, sel: s.sel, tab: s.tab, sources: s.sources }),
};
