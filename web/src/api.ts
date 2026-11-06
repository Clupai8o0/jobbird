// Calls to the local jobbird server. Writes are JSON: the server refuses anything else.

export type Job = {
  id: string;
  title: string;
  company: string;
  company_logo: string;
  location: string | null;
  posted_at: string | null;
  applicants: number | null;
  easy_apply: boolean;
  workplace: string | null;
  employment: string | null;
  salary: string | null;
  score: number | null;
  reason: string | null;
  description: string | null;
  url: string;
  apply_url: string;
};

export type Next = { job: Job | null; wildcard: boolean; skipped: number };

export type Cv =
  | { state: "none" }
  | { state: "making" }
  | { state: "failed"; error: string }
  | { state: "done"; files: { pdf?: string; md?: string; report?: string } };

export type State = {
  tasks: string[];
  message: string;
  reasons: Record<string, string>;
  checkins: { rule: string; question: string }[];
  waiting: number;
  unranked: number;
  unlearned: number;
  spend: { month: number; cap: number };
  cv_model: string;
  yes: { id: string; title: string; company: string; url: string; cv: Cv }[];
};

async function call<T>(path: string, body?: object): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(path, init);
  if (!res.ok) {
    let message = `The server said ${res.status}.`;
    try {
      const detail = (await res.json()).detail;
      if (typeof detail === "string") {
        message = detail;
      }
    } catch {
      // not JSON: keep the status
    }
    throw new Error(message);
  }
  return res.json();
}

const job = (id: string) => `/api/jobs/${encodeURIComponent(id)}`;

export const api = {
  next: () => call<Next>("/api/next"),
  state: () => call<State>("/api/state"),
  decide: (id: string, verdict: "yes" | "no", reason: string) => call(`${job(id)}/decide`, { verdict, reason }),
  skip: (id: string) => call(`${job(id)}/skip`, {}),
  clearSkips: () => call("/api/skips/clear", {}),
  undo: () => call("/api/undo", {}),
  rank: () => call("/api/rank", {}),
  checkin: (rule: string, answer: "yes" | "no" | "later") => call("/api/checkins", { rule, answer }),
  makeCv: (id: string) => call(`${job(id)}/cv`, {}),
};
