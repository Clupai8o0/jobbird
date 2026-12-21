// The seam where the Python server plugs in later. Screens never fetch: they dispatch to the store, and call the
// backend for anything the server would do. Today every method is mocked (./mock.ts) and the store's slices and the
// work queue simulate the results. To go live, write a `serverBackend` with the same methods over web/src/api.ts
// and have the screen dispatch from the promise's result instead of straight away.
import type { Account, ApplyTab, Fact, Job, JobId, Ranking, VerdictKind, WorkAction } from "../model/types";

export interface Backend {
  // Stage 1
  loadJobs(): Promise<{ jobs: Job[]; rankings: Ranking[] }>; // today's picks, snapshot and ranking apart
  startRun(): Promise<void>; // the morning search, now
  decide(jobId: JobId, verdict: VerdictKind, reasons: string[], note: string): Promise<void>; // appends a Decision
  undoDecision(jobId: JobId): Promise<void>; // removes the last Decision this session appended
  // Stage 2. There is no submit method, on purpose: the owner presses Submit on the real page.
  makeCv(applicationId: string): Promise<void>;
  prepareApplication(applicationId: string): Promise<void>;
  fillForm(applicationId: string): Promise<void>;
  setAnswer(applicationId: string, field: string, value: string): Promise<void>;
  askAgent(applicationId: string, text: string): Promise<string>; // the agent's reply; it changes answers, never sends
  openStep(applicationId: string, tab: ApplyTab): Promise<void>;
  confirmApplied(applicationId: string): Promise<void>; // the owner says they pressed Submit themselves
  // Stage 3. Maps and suggests only; never acts on LinkedIn, never writes a message.
  findPeople(company: string): Promise<void>;
  logOutreach(company: string, personId: string, note: string): Promise<void>; // the owner's own record
  // Background tasks
  cancelTask(taskId: number): Promise<void>;
  // Credits
  charge(action: WorkAction, label: string): Promise<void>;
  askForCredits(amount: number, why: string): Promise<void>;
  // Account
  signIn(method: "Google" | "Email", email: string): Promise<{ setupDone: boolean }>;
  signOut(): Promise<void>;
  saveAccount(patch: Partial<Account>): Promise<void>;
  addFact(text: string): Promise<Fact>;
  deleteAccount(): Promise<void>;
}
