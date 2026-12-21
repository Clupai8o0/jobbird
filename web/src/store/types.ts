// The shapes every slice shares: the whole state, every action, and what a slice module exports.
// Type-only imports, so slices can import from here without an import cycle at run time.
import type { AccountAction, AccountState } from "./slices/account";
import type { AdminAction, AdminState } from "./slices/admin";
import type { ApplyAction, ApplyState } from "./slices/apply";
import type { AuthAction, AuthState } from "./slices/auth";
import type { CreditsAction, CreditsState } from "./slices/credits";
import type { JobsAction, JobsState } from "./slices/jobs";
import type { LayoutAction, LayoutState } from "./slices/layout";
import type { LearnedAction, LearnedState } from "./slices/learned";
import type { NavAction, NavState } from "./slices/nav";
import type { PeopleAction, PeopleState } from "./slices/people";
import type { TodayAction, TodayState } from "./slices/today";
import type { WorkAction, WorkState } from "./slices/work";

export interface RootState {
  nav: NavState;
  layout: LayoutState;
  work: WorkState;
  jobs: JobsState;
  auth: AuthState;
  today: TodayState;
  learned: LearnedState;
  apply: ApplyState;
  people: PeopleState;
  credits: CreditsState;
  account: AccountState;
  admin: AdminState;
}

export type AppAction =
  | NavAction
  | LayoutAction
  | WorkAction
  | JobsAction
  | AuthAction
  | TodayAction
  | LearnedAction
  | ApplyAction
  | PeopleAction
  | CreditsAction
  | AccountAction
  | AdminAction
  // The store's own: leaving a preview for a real sign-in swaps the sample state for what's saved (store/index.tsx).
  | { type: "store/replace"; state: RootState };

// Every slice reducer sees every action, plus the whole state from before the action (read only).
// That's how one action changes several slices: a "yes" in Today adds a row in Apply, a finished task marks a CV done.
export type Reducer<S> = (state: S, action: AppAction, root: RootState) => S;

// What each slice file exports as `slice`.
export interface Slice<S> {
  initial: () => S;
  reduce: Reducer<S>;
  // What to save to localStorage. Leave out anything that only makes sense while the page is open. Default: all of it.
  save?: (state: S) => Partial<S> | null;
  // Read a saved copy back; `raw` may be from an older shape, so check it. Default: shallow merge over initial().
  load?: (raw: unknown, initial: S) => S;
}
