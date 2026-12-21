// Which view is open, user or admin, and the one-line flash message. Owned by the shell.
import type { AccountTab, AdminView, Role, View } from "../../model/types";
import type { AppAction, Slice } from "../types";

// What the address bar asked for (shell/routes.ts parses it). Sent once at boot and again on every hash change.
export interface Route {
  gate: "signin" | "welcome" | null; // #signin, #welcome
  view: View | null; // #today #saved #people #learned #credits #account[=tab]
  acTab: AccountTab | null;
  admin: boolean; // #admin
  flags: string[]; // preview seeds: ready empty browser replies low out demo
}

export interface NavState {
  view: View;
  role: Role;
  adminView: AdminView;
  flash: string; // a short message in the sheet's footer; any view change clears it
}

export type NavAction =
  | { type: "app/boot"; route: Route; signedIn: boolean } // the store dispatches this once, after loading
  | { type: "nav/route"; route: Route } // the hash changed while the page was open
  | { type: "nav/view"; view: View }
  | { type: "nav/role"; role: Role }
  | { type: "nav/admin"; view: AdminView }
  | { type: "nav/flash"; text: string }
  // The demo row in the side menu (#demo). Each screen's slice decides what its button does.
  | { type: "demo/replay" }
  | { type: "demo/finish" }
  | { type: "demo/useUp" };

const initial = (): NavState => ({ view: "today", role: "user", adminView: "overview", flash: "" });

function reduce(s: NavState, a: AppAction): NavState {
  switch (a.type) {
    case "app/boot":
    case "nav/route": {
      const r = a.route;
      // A hash change away from #admin goes back to the app; a reload keeps whichever side was open.
      const role = r.admin ? "admin" : a.type === "nav/route" ? "user" : s.role;
      return { ...s, view: r.view ?? s.view, role, flash: "" };
    }
    case "nav/view":
      return { ...s, view: a.view, flash: "" };
    case "nav/role":
      return { ...s, role: a.role };
    case "nav/admin":
      return { ...s, adminView: a.view };
    case "nav/flash":
      return { ...s, flash: a.text };
    case "auth/setupDone": // the new account opens on Today (the gate also asks for it; doing both is harmless)
    case "auth/signedOut":
    case "account/deleted":
      return { ...s, view: "today", role: "user", flash: "" };
    default:
      return s;
  }
}

// The flash doesn't survive a reload.
export const slice: Slice<NavState> = { initial, reduce, save: (s) => ({ view: s.view, role: s.role, adminView: s.adminView }) };
