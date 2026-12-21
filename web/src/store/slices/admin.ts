// The admin's own view state: which admin page, the cost log filters. Owned by the admin screen agent.
// Money changes (rules, allowance, grants, requests, pause, stop all) are admin/* actions handled in credits.ts.
// Layout bits (widget order, full-window widget, menu width) are in layout.ts. Admin sees usage only, never a
// person's CV, answers or jobs.
import type { AppAction, Slice } from "../types";

export interface AdminState {
  tableOpen: boolean;
  logUser: string; // "" = everyone
  logAction: string; // "" = every action
}

export type AdminAction = { type: "admin/table"; open: boolean } | { type: "admin/logFilter"; user?: string; action?: string };

const initial = (): AdminState => ({ tableOpen: false, logUser: "", logAction: "" });

function reduce(s: AdminState, a: AppAction): AdminState {
  switch (a.type) {
    case "admin/table":
      return { ...s, tableOpen: a.open };
    case "admin/logFilter":
      return { ...s, logUser: a.user ?? s.logUser, logAction: a.action ?? s.logAction };
    default:
      return s;
  }
}

export const slice: Slice<AdminState> = { initial, reduce };
