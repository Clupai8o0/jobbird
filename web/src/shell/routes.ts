// The address bar, using the mockup's hashes (a7 ~4670). A view hash opens that view; #signin and #welcome open the
// gate; seed flags load preview data (combine them: #saved&low). See ARCHITECTURE.md for the full table.
import type { AccountTab, View } from "../model/types";
import type { Route } from "../store/slices/nav";
import type { RootState } from "../store/types";

const VIEWS: View[] = ["today", "saved", "people", "learned", "credits", "account"];
const TABS: AccountTab[] = ["profile", "cv", "search", "privacy"];
const FLAGS = ["ready", "empty", "browser", "replies", "low", "out", "demo"];

export function parseHash(hash: string): Route {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const gate = q.has("welcome") ? "welcome" : q.has("signin") ? "signin" : null;
  let view = VIEWS.find((v) => q.has(v)) ?? null;
  if (!view && (q.has("browser") || q.has("replies"))) {
    view = "saved";
  }
  const tab = q.get("account");
  return {
    gate,
    view,
    acTab: tab && (TABS as string[]).includes(tab) ? (tab as AccountTab) : null,
    admin: q.has("admin"),
    flags: FLAGS.filter((f) => q.has(f)),
  };
}

// The hash for what's on screen now, so a reload comes back to it.
export function hashFor(s: RootState): string {
  if (s.auth.stage === "signin") {
    return "#signin";
  }
  if (s.auth.stage === "setup") {
    return "#welcome";
  }
  if (s.nav.role === "admin") {
    return "#admin";
  }
  if (s.nav.view === "account") {
    return `#account=${s.account.tab}`;
  }
  return `#${s.nav.view}`;
}
