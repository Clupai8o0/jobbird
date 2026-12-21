// The browser-only backend: every call succeeds at once and nothing leaves the page. The store and the task queue
// (shell/useTaskRunner.ts) play out what the server would do, with the mockup's timings.
import { SAMPLE_JOBS, SAMPLE_RANKINGS } from "../data/jobs";
import type { Backend } from "./types";

const done = () => Promise.resolve();

export const mockBackend: Backend = {
  loadJobs: () => Promise.resolve({ jobs: SAMPLE_JOBS, rankings: SAMPLE_RANKINGS }),
  startRun: done,
  decide: done,
  undoDecision: done,
  makeCv: done,
  prepareApplication: done,
  fillForm: done,
  setAnswer: done,
  askAgent: () => Promise.resolve("Mock only: the real agent would change the answers here. It can only use your CV, your facts and what you tell it."),
  openStep: done,
  confirmApplied: done,
  findPeople: done,
  logOutreach: done,
  cancelTask: done,
  charge: done,
  askForCredits: done,
  signIn: () => Promise.resolve({ setupDone: false }),
  signOut: done,
  saveAccount: done,
  addFact: (text) => Promise.resolve({ id: `f${Date.now()}`, text, addedAt: "4 Nov" }),
  deleteAccount: done,
};
