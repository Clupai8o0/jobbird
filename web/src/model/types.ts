// The app's data, derived from what the approved mockup (docs/ui-directions/a7-field-guide.html) tracks in its
// state object `S`. Everything here is plain JSON so the store can save it to localStorage as is.
// Hard rules these types keep: no photos of people, no message text written by jobbird, no submit state jobbird sets.

// ---------- Jobs (stage 1) ----------

// LinkedIn's own job id. Every record about a job is keyed by it, never by a position in a list.
export type JobId = string;

// One LinkedIn job as fetched: a snapshot of the ad, nothing the owner or jobbird decided about it.
export interface Job {
  id: JobId;
  title: string;
  company: string;
  location: string;
  posted: string; // ISO date, "" when LinkedIn didn't say
  applicants: number | null;
  easy: boolean; // LinkedIn Easy Apply
  workplace: string; // "on_site", "hybrid", "remote" or ""
  employment: string; // "internship", "full_time", ... or ""
  salary: string;
  desc: string;
  url: string;
  logo?: string; // company logo link from Apify; absent in sample data, which shows a made-up sample mark
}

// A job ready to show: the title split for display (the mockup's shape()).
export interface JobView extends Job {
  main: string; // title before the first "(" or " - "
  sub: string; // the rest, commas instead of brackets
  city: string;
}

// How well a job fits, kept apart from the job so a re-rank never touches the snapshot. The UI shows the band;
// the number only sorts.
export type Band = "strong" | "possible" | "wildcard";
export interface Ranking {
  jobId: JobId;
  band: Band;
  reason: string; // why it suits the owner, one sentence
  score: number; // 0-100, internal: sorting only, never shown
  ranAt: string; // ISO time of the ranking run
  unknown?: string; // an eligibility rule the ad hints at but doesn't state ("Citizenship not mentioned"), shown beside the reason
}

// The no-reasons the owner can tag, keyed by the digit that toggles them.
export type ReasonKey = "1" | "2" | "3" | "4" | "5" | "6" | "7";

// One answer the owner gave about a job. Decisions are append-only: the current verdict is the job's last entry,
// so learning and undo can see what changed. "later" survives across days; "no" sticks (the job isn't shown again).
export type VerdictKind = "yes" | "no" | "later";
export interface Decision {
  jobId: JobId;
  verdict: VerdictKind;
  reasons: ReasonKey[]; // only for a no
  note: string; // optional words, typed after the answer
  at: string; // ISO time
}

// One step of the today undo stack. Undo removes the decision that step appended, nothing older.
export interface TodayOp {
  jobId: JobId;
  sel: JobId | null; // what was open before
  again: JobId[];
  nav?: boolean; // a later-again that only moved on and appended nothing
}

// ---------- Background work ----------

// One step a task card shows ("Scoring new jobs against your CV, 12 of 41").
export interface PlanStep {
  t: string;
  ms: number; // how long the mock spends on it
  of?: number; // counts up to this while the step runs
}

export type TaskKind = "run" | "learn" | "cv" | "people" | "prep" | "fill";
export type TaskStatus = "queued" | "running" | "blocked" | "failed" | "cancelled" | "done";

// A piece of background work. Durable: the server keeps it across reloads and runs one at a time, like the real
// single worker thread. The side menu shows the queue.
export interface Task {
  id: number;
  kind: TaskKind;
  jobId?: JobId; // the job it works for (cv, prep, fill)
  arg: string; // anything else it needs: the company for people, "" for run/learn
  title: string;
  steps: PlanStep[];
  done: string; // the side menu's log line once it finishes
  status: TaskStatus;
  why: string; // for blocked or failed: what stopped it, in plain words
  progress: { step: number; count: number }; // step -1 before it starts
  startedAt: number | null; // performance.now() when it began (mock timing only)
  ran?: number; // ms it had run when paused, so Carry on picks up from there (mock timing only)
  cost: number | null; // LedgerRow.id it was charged under, so a cancelled task can be refunded
}

// ---------- Profile ----------

// One uploaded CV. Versions are kept so a tailored CV can say which one it came from.
export interface CvVersion {
  id: string;
  file: string;
  addedAt: string; // "12 Oct"
  sample: boolean; // the sample CV, not the owner's
}

// A true fact the owner told jobbird. CVs and form answers may only use these and the CV; drafts record which.
export interface Fact {
  id: string;
  text: string;
  addedAt: string;
}

export interface Profile {
  cvs: CvVersion[]; // newest last; the last one is in use
  facts: Fact[];
  lastFact?: number; // highest fact number ever given out, so a removed fact's id is never reused
}

// ---------- Apply (stage 2) ----------

// Where an application has got to. One status, plus the event log of how it got there.
// "your-turn": the form is filled and the owner reviews and presses Submit. "applied" only follows the owner's own
// confirmation. "archived": the yes became a no; the CV and answers are kept, never deleted.
export type ApplicationStatus =
  | "no-cv"
  | "drafting-cv"
  | "cv-ready"
  | "cv-stopped"
  | "drafting-answers"
  | "needs-you"
  | "ready-to-fill"
  | "filling"
  | "your-turn"
  | "applied"
  | "archived";

export interface ApplicationEvent {
  at: string; // ISO time
  status: ApplicationStatus;
  note: string; // "Truth check stopped: a new number in line 4", "You confirmed you applied"
}

export type ApplyTab = "job" | "cv" | "form" | "browser" | "replies";

// Where an answer came from. "none": jobbird found no true fact for it and won't guess; the owner has to answer.
export type AnswerSource = { kind: "cv"; line: string } | { kind: "fact"; factId: string } | { kind: "typed" } | { kind: "none" };

// One question on an application form and jobbird's answer to it.
export interface FormAnswer {
  k: string;
  q: string;
  value: string;
  source: AnswerSource;
  locked?: boolean; // the CV file itself
  proposal?: string; // a change the chat suggested; nothing changes until the owner accepts it (Apply)
}

// A line in the chat with the agent about this application's answers. jobbird only changes answers; it never sends.
export interface ChatMsg {
  who: "you" | "jobbird";
  text: string;
}

// An email the owner got back after applying, sorted by kind (mock: the watch-mail setting).
export interface Reply {
  kind: "got" | "interview" | "ask" | "no";
  label: string;
  sum: string;
  from: string;
  day: string;
  id?: string; // Apply: so a suggestion can be confirmed or dismissed
  suggest?: OutcomeResult; // Apply: the result this email seems to point to; the owner must confirm it
  handled?: "set" | "dismissed"; // Apply: what the owner did with the suggestion
}

// The owner's own result for an application (Apply's Outcome tab). Only the owner sets it.
export type OutcomeResult = "waiting" | "interview" | "offer" | "no";

// A yes on its way to an application. Separate from the Decision: undoing or changing the yes archives it.
export interface Application {
  id: string;
  jobId: JobId;
  status: ApplicationStatus;
  events: ApplicationEvent[]; // oldest first; the last one matches status
  cv: { version: string; facts: string[] } | null; // the tailored CV: CvVersion.id it came from and Fact ids it used
  cvCharge: number | null; // LedgerRow.id paid for the CV, so a stopped CV can be refunded
  formCharge: number | null;
  answers: FormAnswer[];
  chat: ChatMsg[];
  opened: boolean; // the owner opened the filled page
  captcha: boolean; // the page has a check only the owner can do
  appliedAt: string | null; // set only when the owner confirms they pressed Submit
  replies: Reply[];
  // Apply screen extras (all optional):
  ownCv?: string; // the owner's own file, used as is instead of a tailored CV
  held?: ApplicationStatus; // while archived: the status to restore to (work that finished meanwhile moves it on)
  // waiting on "Did it go through?" before appliedAt is set. "opened": the owner said they submitted it in the window
  // they opened (opening it alone asks nothing)
  confirming?: "pressed" | "opened" | "self" | null;
  page?: Record<string, string>; // what's typed on the company's page now (FormAnswer.k to text); while a fill is paused, what it had typed
  // The facts the CV and answers used, copied as they were when it was applied or archived. An applied CV shows these
  // (it was sent with them); a restore compares them with the facts now to flag a draft whose facts changed.
  frozenFacts?: Fact[];
  frozenHeader?: { name: string; email: string; phone: string }; // the CV's name and contact line at the same moment
  pageCv?: boolean; // the CV file is attached on the page
  tookOver?: boolean; // the owner took over the fill part way
  sent?: boolean; // the owner pressed the page's own Submit (their press, never jobbird's)
  result?: OutcomeResult; // the owner's own result after applying
  followUp?: string; // YYYY-MM-DD, default 7 days after applying
  needsReview?: string; // set when a fact this draft used was changed or removed; cleared when the owner checks it
}

// ---------- People (stage 3) ----------

export type PersonKind = "hire" | "peer" | "fresh";

// A public work fact about someone (their role, how long they've been there, a talk they gave).
export interface PublicFact {
  id: string;
  text: string;
  source?: string; // where it came from, for the card's citation: "their LinkedIn profile", "a public post"
  fetched?: string; // when jobbird read it ("3 Nov"); profiles refresh after 30 days, posts after 7
}

// Someone at a company worth knowing. Public work facts only: no photo, no email. Each talking point cites the fact
// it rests on. jobbird gives talking points and advice; the owner writes every word and does every action.
export interface Person {
  id: string;
  name: string;
  kind: PersonKind;
  title: string;
  since: string; // "3 years there"
  why: string;
  facts: PublicFact[];
  talk: { text: string; factId: string }[]; // never a drafted message
  advice: string;
  basis?: "inferred" | "stated"; // is `why` jobbird's guess or a stated fact? Inferred ones are labelled as guesses
  basisFrom?: string; // what the guess or fact rests on: "their title", "their start date"
  url?: string; // their public LinkedIn profile; "Open on LinkedIn" opens only this
}

// The people lookup for one company (keyed by company name in the people slice).
export interface CompanyMap {
  state: "waiting" | "making" | "done";
  people: Person[];
  open: string | null; // Person.id shown open
  charge: number | null; // LedgerRow.id, refunded if the lookup is dropped before it finishes
  fetched?: string; // when the map was made ("4 Nov"); one map per company, reused across its jobs
}

// The owner's own record that they reached out to someone: who, when, and their note. jobbird never sends anything.
export interface Outreach {
  id: string;
  company: string;
  personId: string;
  at: string; // ISO time
  note: string;
}

// ---------- Credits ----------

export type WorkAction = "search" | "cv" | "fill" | "people";

// What each paid action costs in credits. Set by the admin.
export type CreditRules = Record<WorkAction, number>;

// One charge or refund. Append-only, and the only source of truth: no balance is stored anywhere, every balance
// and admin total is a sum over it.
export interface LedgerRow {
  id: number;
  day: string; // "4 Nov"
  user: string; // AppUser.id
  action: WorkAction;
  label: string;
  credits: number; // negative for a refund
  apify: number; // dollars
  anthropic: number; // dollars
  refundOf?: number; // the LedgerRow.id this row gives back
  mock?: boolean; // made by the demo buttons, left out of admin totals
  kind?: "refill" | "grant"; // credits given, not work: the monthly refill or extra from the admin. `action` is unused
}

// A person using this jobbird server, as the admin sees them. Usage only, never their CV, answers or jobs.
export interface AppUser {
  id: string;
  name: string;
  status: "active" | "paused";
}

// Someone asking the admin for more credits before the refill.
export interface CreditRequest {
  user: string;
  amount: number;
  why: string;
  day?: string; // when they asked ("4 Nov")
}

// Why today's search didn't run, or "" when it can.
export type RunBlock = "" | "ready" | "short" | "off" | "paused" | "stopped";

// ---------- Account ----------

// The owner's details, search prefs and toggles (the mockup's SAMPLE()). The CV and facts are in Profile.
export interface Account {
  name: string;
  email: string;
  phone: string;
  method: string; // how they signed in: "Google" or "Email"
  rights: "" | "yes" | "no"; // right to work in Australia
  start: string; // when they can start
  titles: string[];
  places: string[];
  levels: string[];
  words: string; // "what I want", in the owner's words
  helper: boolean; // let jobbird fill forms in the browser
  mailDaily: boolean;
  mailRefill: boolean;
  watchMail: boolean; // read replies from the inbox
}

export type AccountTab = "profile" | "cv" | "search" | "privacy";

// The first-run setup draft, before it becomes the Account.
export interface SetupDraft {
  cvFile: string;
  name: string;
  email: string;
  phone: string;
  rights: "" | "yes" | "no";
  start: string;
  titles: string[];
  places: string[];
  levels: string[];
  err: string;
  errAt: string;
  cvSample: boolean;
  facts?: string[]; // step 2's "Anything else that's true": become Facts with ids at Finish
  words?: string; // step 3's "In your own words": what the owner wants, read by ranking, never changed by jobbird
}

// ---------- Layout ----------

export type Pane = "side" | "list" | "sheet";
export type Widget = "chart" | "services" | "requests";

// Pane widths and minimised rails, remembered between visits. The three panes keep their order: no reordering.
export interface Layout {
  side: number; // px, 170-340
  list: number; // px, 230-520
  sideMin: boolean; // the menu shrunk to a 56px rail ([)
  listMin: boolean; // the list shrunk to a 56px rail (])
  widgets: Widget[]; // admin overview order
  wmax: Widget | null; // admin widget open full window
  adminSide: number;
}

// ---------- Navigation ----------

export type View = "today" | "saved" | "people" | "learned" | "credits" | "account";
export type AdminView = "overview" | "users" | "rules" | "log";
export type Role = "user" | "admin";
// Which kind of thing the sheet shows. Drives the mockup's body[data-detail] styles (dark wallpaper states).
export type Detail = "job" | "wait" | "done" | "paused" | "people" | "account" | "learned" | "credits";
