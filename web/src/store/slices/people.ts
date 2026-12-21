// People: who's worth knowing at each saved job's company, and the owner's own outreach record. Owned by the
// people screen agent. Hard rules: jobbird never acts on LinkedIn and never writes the message. No photos.
// A map is made once per company (a paid lookup) and reused for every saved job there.
import type { Dispatch } from "react";
import { TODAY } from "../../data/credits";
import { peopleFor, seedMaps } from "../../data/people";
import type { CompanyMap, JobView, Outreach } from "../../model/types";
import type { AppAction, RootState, Slice } from "../types";
import { activeApps } from "./apply";
import { jobOf } from "./jobs";
import { taskOf } from "./work";
import { lastChargeId } from "./credits";

export interface PeopleState {
  maps: Record<string, CompanyMap>; // keyed by company name
  outreach: Outreach[]; // what the owner did themselves, newest last
  sel: string | null; // company open in the sheet
}

export type PeopleAction =
  | { type: "people/select"; company: string }
  | { type: "people/move"; step: 1 | -1 }
  | { type: "people/find"; company: string } // straight after credits/spend (its charge is recorded); work/enqueue "people" follows
  | { type: "people/open"; personId: string } // open or close one person's card
  | { type: "people/logOutreach"; entry: Outreach } // the owner says they reached out; jobbird only records it
  | { type: "people/removeOutreach"; id: string };

const initial = (): PeopleState => ({ maps: seedMaps(false), outreach: [], sel: null });

// One entry per company with an active application, in Apply's order.
export const peopleCompanies = (root: RootState) => [
  ...new Set(activeApps(root.apply).map((a) => jobOf(root.jobs, a.jobId)?.company).filter((c): c is string => Boolean(c))),
];

// The saved jobs at a company: one map serves them all.
export const jobsAt = (root: RootState, company: string): JobView[] =>
  activeApps(root.apply)
    .map((a) => jobOf(root.jobs, a.jobId))
    .filter((j): j is JobView => Boolean(j && j.company === company));

export const outreachTo = (s: PeopleState, company: string, personId: string) => s.outreach.filter((o) => o.company === company && o.personId === personId);

// For other screens (Apply's "People at X" link): open People on this company.
export function openPeople(dispatch: Dispatch<AppAction>, company: string) {
  dispatch({ type: "nav/view", view: "people" });
  dispatch({ type: "people/select", company });
}

const withMap = (s: PeopleState, company: string, change: Partial<CompanyMap>): PeopleState => {
  const map = s.maps[company];
  return map ? { ...s, maps: { ...s.maps, [company]: { ...map, ...change } } } : s;
};

function reduce(s: PeopleState, a: AppAction, root: RootState): PeopleState {
  switch (a.type) {
    case "nav/view": {
      const list = peopleCompanies(root);
      return a.view === "people" && (s.sel === null || !list.includes(s.sel)) ? { ...s, sel: list[0] ?? null } : s;
    }
    case "app/boot":
      return a.route.view === "people" ? { ...s, sel: peopleCompanies(root)[0] ?? null } : s;
    case "people/select":
      return { ...s, sel: a.company };
    case "people/move": {
      const list = peopleCompanies(root);
      if (!list.length) {
        return s;
      }
      const at = s.sel === null ? -1 : list.indexOf(s.sel);
      return { ...s, sel: list[Math.max(0, Math.min(list.length - 1, at + a.step))] };
    }
    case "people/find":
      if (s.maps[a.company]) {
        return s;
      }
      return { ...s, maps: { ...s.maps, [a.company]: { state: "waiting", people: [], open: null, charge: lastChargeId(root.credits) } } };
    case "people/open": {
      const map = s.sel ? s.maps[s.sel] : undefined;
      return map && s.sel ? withMap(s, s.sel, { open: map.open === a.personId ? null : a.personId }) : s;
    }
    case "people/logOutreach":
      return { ...s, outreach: [...s.outreach, a.entry] };
    case "people/removeOutreach":
      return { ...s, outreach: s.outreach.filter((o) => o.id !== a.id) };
    case "work/start":
    case "work/finish":
    case "work/cancel":
    case "work/resume": {
      const t = taskOf(root, a);
      if (!t || t.kind !== "people" || !s.maps[t.arg]) {
        return s;
      }
      if (a.type === "work/start") {
        return withMap(s, t.arg, { state: "making" });
      }
      if (a.type === "work/resume") {
        return withMap(s, t.arg, { state: "waiting" });
      }
      if (a.type === "work/cancel") {
        // Nobody needs it now: the map goes (the credits slice gives the charge back).
        const { [t.arg]: _gone, ...maps } = s.maps;
        return { ...s, maps };
      }
      const people = peopleFor(t.arg);
      return withMap(s, t.arg, { state: "done", people, open: people[0]?.id ?? null, fetched: TODAY });
    }
    case "auth/setupDone":
    case "account/deleted":
      return { maps: seedMaps(true), outreach: [], sel: null };
    default:
      return s;
  }
}

export const slice: Slice<PeopleState> = { initial, reduce };
