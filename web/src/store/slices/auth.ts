// Sign-in and first-run setup (the gate). Owned by the gate screen agent (screens/gate).
// Mock: nothing leaves the browser. A sign-in is a dispatch, the account lives in localStorage.
import { LEVELS } from "../../data/account";
import type { SetupDraft } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import type { Route } from "./nav";

export type AuthStage = "signin" | "setup" | "app";

export interface AuthState {
  stage: AuthStage; // which of the gate screens, or the app
  signStep: "form" | "check"; // on the sign-in stage: the form, or "Check your email" after asking for a link
  signedIn: boolean;
  setupDone: boolean;
  method: string; // "Google" | "Email"
  gateNote: string; // "You're signed out." above the sign-in form
  signEmail: string; // the email typed on the sign-in screen
  step: number; // setup step, 1-based
  stepFrom: number; // the step before this one, so the wren can fly from it
  draft: SetupDraft | null; // setup answers so far
  enter: "" | "first" | "next" | "back"; // which way the gate animates in (.gate[data-enter])
  fresh: boolean; // a brand-new person: no history, nothing saved, nothing learned
  preview: boolean; // opened from a preview link: sample data, nothing saved
  demo: boolean; // #demo: show the demo buttons in the side menu
}

export const PREVIEW_FLAGS = ["ready", "empty", "browser", "replies", "low", "out", "demo"];

// A preview link shows sample data and saves nothing: any seed flag, or a view link opened while signed out.
export function isPreview(r: Route, signedIn: boolean): boolean {
  return r.gate === null && (r.flags.some((f) => PREVIEW_FLAGS.includes(f)) || ((r.view !== null || r.admin) && !signedIn));
}

export type AuthAction =
  | { type: "auth/signedIn"; email: string; method: string }
  | { type: "auth/checkEmail"; email: string } // a sign-in link was sent: show "Check your email"
  | { type: "auth/otherEmail" } // back from "Check your email" to the form
  | { type: "auth/setupStart"; email: string }
  | { type: "auth/setupStep"; step: number; draft: SetupDraft }
  | { type: "auth/draft"; patch: Partial<SetupDraft> } // a field changed; the step stays
  | { type: "auth/setupDone"; draft: SetupDraft } // the account slice turns the draft into the Account
  | { type: "auth/signedOut" }
  | { type: "auth/gateNote"; text: string };

export const blankDraft = (email = ""): SetupDraft => ({
  cvFile: "",
  name: "",
  email,
  phone: "",
  rights: "",
  start: "",
  titles: [],
  places: [],
  levels: [...LEVELS],
  err: "",
  errAt: "",
  cvSample: false,
  facts: [],
  words: "",
});

const initial = (): AuthState => ({
  stage: "signin",
  signStep: "form",
  signedIn: false,
  setupDone: false,
  method: "Google",
  gateNote: "",
  signEmail: "",
  step: 1,
  stepFrom: 1,
  draft: null,
  enter: "first",
  fresh: false,
  preview: false,
  demo: false,
});

function reduce(s: AuthState, a: AppAction, root: RootState): AuthState {
  switch (a.type) {
    case "app/boot": {
      // The mockup's start-up (a7 ~4670): gate links win; a preview link or a signed-in person goes to the app.
      const r = a.route;
      const preview = isPreview(r, a.signedIn);
      const next = { ...s, preview, demo: r.flags.includes("demo"), enter: "first" as const, signStep: "form" as const };
      if (r.gate === "welcome") {
        return { ...next, stage: "setup", step: 1, stepFrom: 1, draft: blankDraft() };
      }
      if (r.gate === "signin" || (!preview && !a.signedIn)) {
        return { ...next, stage: "signin" };
      }
      return { ...next, stage: "app" };
    }
    case "auth/checkEmail":
      return { ...s, signStep: "check", signEmail: a.email, gateNote: "", enter: "next" };
    case "auth/otherEmail":
      return { ...s, signStep: "form", gateNote: "", enter: "back" };
    case "auth/signedIn":
      // A returning person goes straight to their jobs; anyone else sets up first. Straight to the CV: no welcome page.
      if (returning(root, a.email)) {
        return { ...s, stage: "app", signStep: "form", signedIn: true, method: a.method, gateNote: "", preview: false };
      }
      return { ...s, method: a.method, stage: "setup", signStep: "form", step: 1, stepFrom: 1, draft: blankDraft(a.email), gateNote: "", enter: "next" };
    case "auth/setupStart":
      return { ...s, stage: "setup", step: 1, stepFrom: 1, draft: blankDraft(a.email), enter: "next" };
    case "auth/setupStep":
      return { ...s, step: a.step, stepFrom: s.step, draft: a.draft, enter: a.step > s.step ? "next" : a.step < s.step ? "back" : s.enter };
    case "auth/draft":
      return s.draft ? { ...s, draft: { ...s.draft, ...a.patch } } : s;
    case "auth/setupDone":
      return { ...s, stage: "app", signedIn: true, setupDone: true, draft: null, fresh: true, preview: false, gateNote: "" };
    case "auth/signedOut":
      return { ...s, stage: "signin", signStep: "form", signedIn: false, gateNote: "You're signed out.", enter: "first" };
    case "auth/gateNote":
      return { ...s, gateNote: a.text };
    case "account/deleted":
      // A preview's delete only resets the sample: it stays a preview, so nothing is saved over the real account.
      return { ...initial(), preview: s.preview, gateNote: "Your account and everything in it are deleted." };
    default:
      return s;
  }
}

// Signing in with this email goes straight to the app: setup is done and it's the saved account's address (an email
// link for a different address is someone new). Today runs its new-day rollover on the same check.
export function returning(root: RootState, email: string): boolean {
  return root.auth.setupDone && (!email || email.toLowerCase() === root.account.account.email.toLowerCase());
}

// Only who is signed in is kept; the gate screens always start fresh.
export const slice: Slice<AuthState> = {
  initial,
  reduce,
  save: (s) => ({ signedIn: s.signedIn, setupDone: s.setupDone, method: s.method, fresh: s.fresh }),
};

// The order of the gate's screens, so a move between two of them slides the right way.
export const gateScreen = (s: AuthState) => (s.stage === "setup" ? `setup:${s.step}` : s.signStep === "check" ? "check" : "signin");

// Looks like an email address. The server checks it properly when it sends the link.
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
