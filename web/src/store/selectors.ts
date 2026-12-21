// Selectors the shell needs across slices. Screen-specific selectors live in their own slice file, not here.
import { ME } from "../data/credits";
import type { Detail } from "../model/types";
import { activeApps } from "./slices/apply";
import { isLow, leftFor } from "./slices/credits";
import { peopleCompanies } from "./slices/people";
import { openCount } from "./slices/today";
import type { RootState } from "./types";

// Views with a list pane beside the sheet.
export const hasList = (s: RootState) => s.nav.view === "today" || s.nav.view === "saved" || s.nav.view === "people";

// What the sheet shows (the mockup's body[data-detail]). wait/done/paused are Today's wallpaper states.
export function selectDetail(s: RootState): Detail {
  const v = s.nav.view;
  if (v === "people" || v === "account" || v === "learned" || v === "credits") {
    return v;
  }
  if (v === "saved") {
    return "job";
  }
  const t = s.today;
  if (t.sel !== null) {
    return "job";
  }
  if (t.handoff) {
    return "wait";
  }
  if (t.arrived < t.picks.length) {
    return t.runBlocked && !s.work.tasks.some((a) => a.kind === "run") ? "paused" : "wait";
  }
  return "done";
}

// The counts beside each menu item.
export function navCounts(s: RootState) {
  return {
    today: openCount(s.today) || "",
    saved: activeApps(s.apply).length,
    people: peopleCompanies(s).length || "",
    learnedNew: s.learned.question || s.learned.learnedNew,
    credits: leftFor(s.credits, ME),
    low: isLow(s.credits),
  };
}
