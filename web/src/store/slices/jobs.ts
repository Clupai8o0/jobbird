// Job snapshots and their rankings, keyed by LinkedIn job id. Shared by Today, Apply and People. Owned by the today
// screen agent. A job never holds a decision; a re-rank replaces the Ranking, never the Job.
import { EARLIER_JOBS, EARLIER_RANKINGS } from "../../data/earlier";
import { SAMPLE_JOBS, SAMPLE_RANKINGS, SEED_JOBS } from "../../data/jobs";
import { UNKNOWNS } from "../../data/learned";
import type { Band, JobId, JobView, Ranking } from "../../model/types";
import type { AppAction, Slice } from "../types";

export interface JobsState {
  byId: Record<JobId, JobView>;
  rankings: Record<JobId, Ranking>;
}

export type JobsAction = { type: "jobs/ranked"; rankings: Ranking[] }; // a learning run re-ranked waiting jobs

const withUnknown = (r: Ranking): Ranking => (UNKNOWNS[r.jobId] ? { ...r, unknown: UNKNOWNS[r.jobId] } : r);

const initial = (): JobsState => ({
  byId: Object.fromEntries([...SAMPLE_JOBS, ...SEED_JOBS, ...EARLIER_JOBS].map((j) => [j.id, j])),
  rankings: Object.fromEntries([...SAMPLE_RANKINGS, ...EARLIER_RANKINGS].map((r) => [r.jobId, withUnknown(r)])),
});

function reduce(s: JobsState, a: AppAction): JobsState {
  switch (a.type) {
    case "jobs/ranked":
      return { ...s, rankings: { ...s.rankings, ...Object.fromEntries(a.rankings.map((r) => [r.jobId, r])) } };
    default:
      return s;
  }
}

// Jobs come from the sample data, not storage.
export const slice: Slice<JobsState> = { initial, reduce, save: () => null };

export const jobOf = (s: JobsState, id: JobId | null | undefined): JobView | null => (id ? s.byId[id] ?? null : null);
export const rankingOf = (s: JobsState, id: JobId | null | undefined): Ranking | null => (id ? s.rankings[id] ?? null : null);

// Best fit first. The score only sorts; the screen shows the band.
export const byFit = (s: JobsState) => (a: JobId, b: JobId) => (rankingOf(s, b)?.score ?? 0) - (rankingOf(s, a)?.score ?? 0);

// How the band reads on the sheet and in the list. Never a number (scores move about 10 between runs).
export const FIT_LABEL: Record<Band, string> = { strong: "Strong fit", possible: "Possible fit", wildcard: "Wildcard" };
export const FIT_SHORT: Record<Band, string> = { strong: "Strong", possible: "Possible", wildcard: "Wildcard" };
