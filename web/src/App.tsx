import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Cv, type Job, type Next, type State } from "./api";
import HeaderWren from "./wren/HeaderWren";

const PREVIEW = 600; // characters of the description shown before "Show all"
const MAX_REASON = 2000; // the server refuses longer reasons
type Mode = "card" | "yes" | "no";

export default function App() {
  const [next, setNext] = useState<Next | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [mode, setMode] = useState<Mode>("card");
  const [tags, setTags] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [full, setFull] = useState(false);
  const [saved, setSaved] = useState(""); // the last answer, so it can be undone
  const [error, setError] = useState(""); // the last action that failed
  const [offline, setOffline] = useState(""); // the last refresh failed: is the server running?
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false); // set at once, so a fast second key press can't send the same answer twice
  const generation = useRef(0); // a poll that answers after a newer refresh mustn't bring back an old card
  const job = next?.job ?? null;

  const refresh = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const [n, s] = await Promise.all([api.next(), api.state()]);
      if (mine === generation.current) {
        setNext(n);
        setState(s);
        setOffline("");
      }
    } catch (e) {
      if (mine === generation.current) {
        setOffline((e as Error).message);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Background work (learning, ranking, CVs) runs on the server: check on it until it's done.
  const busy = !!state && (state.tasks.length > 0 || state.yes.some((y) => y.cv.state === "making"));
  useEffect(() => {
    if (!busy) {
      return;
    }
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  // A new card starts with nothing picked.
  useEffect(() => {
    setMode("card");
    setTags([]);
    setText("");
    setFull(false);
  }, [job?.id]);

  async function act(fn: () => Promise<unknown>, after?: string) {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError("");
    try {
      await fn();
      if (after !== undefined) {
        setSaved(after);
      }
      await refresh();
    } catch (e) {
      const message = (e as Error).message;
      await refresh(); // the card may have changed under us (another tab, an undo)
      setError(message);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function save(verdict: "yes" | "no") {
    if (!job || !state) {
      return;
    }
    const words = text.trim();
    const reason = (verdict === "yes" ? words : [...tags.map((k) => state.reasons[k]), words].filter(Boolean).join("; "))
      .slice(0, MAX_REASON);
    act(() => api.decide(job.id, verdict, reason), `${verdict === "yes" ? "Yes" : "No"}: ${job.title} at ${job.company}`);
  }

  function answer(m: Mode) {
    setMode(m);
    setTags([]);
    setText("");
  }

  function toggle(key: string) {
    setTags((t) => (t.includes(key) ? t.filter((k) => k !== key) : [...t, key]));
  }

  const undo = () => act(() => api.undo(), "");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === "Escape") {
        setMode("card");
        return;
      }
      // Enter on a focused button presses that button instead.
      if (e.key === "Enter" && mode !== "card" && (e.target instanceof HTMLInputElement || e.target === document.body)) {
        e.preventDefault();
        save(mode);
        return;
      }
      if (typing || !job) {
        return;
      }
      if (mode === "card") {
        if (e.key === "y" || e.key === "n") {
          e.preventDefault(); // so the letter doesn't land in the box that opens
          answer(e.key === "y" ? "yes" : "no");
        } else if (e.key === "s") {
          act(() => api.skip(job.id));
        } else if (e.key === "u") {
          undo();
        } else if (e.key === "o" && job.url) {
          window.open(job.url, "_blank", "noopener,noreferrer");
        }
      } else if (mode === "no" && state?.reasons[e.key]) {
        toggle(e.key);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <main>
      <header>
        <div className="brand">
          <h1>jobbird</h1>
          <HeaderWren />
        </div>
        {state && (
          <span className="small">
            {state.waiting} waiting · Apify ${state.spend.month.toFixed(2)} of ${state.spend.cap.toFixed(0)} this month
          </span>
        )}
      </header>

      {state?.checkins.map((c) => (
        <div className="checkin" key={c.rule}>
          <p>{c.question}</p>
          <button onClick={() => act(() => api.checkin(c.rule, "yes"))}>Yes</button>
          <button onClick={() => act(() => api.checkin(c.rule, "no"))}>No</button>
          <button className="quiet" onClick={() => act(() => api.checkin(c.rule, "later"))}>
            Ask me later
          </button>
        </div>
      ))}

      {saved && (
        <p className="saved">
          Saved. {saved}{" "}
          <button className="link" onClick={undo}>
            Undo (u)
          </button>
        </p>
      )}

      {job ? (
        <>
          <JobCard job={job} wildcard={!!next?.wildcard} full={full} setFull={setFull} />
          {mode === "card" && (
            <div className="actions">
              <button className="yes" disabled={sending} onClick={() => answer("yes")}>
                Yes <kbd>y</kbd>
              </button>
              <button className="no" disabled={sending} onClick={() => answer("no")}>
                No <kbd>n</kbd>
              </button>
              <button className="quiet" disabled={sending} onClick={() => act(() => api.skip(job.id))}>
                Skip <kbd>s</kbd>
              </button>
            </div>
          )}
          {mode !== "card" && state && (
            <div className="answer">
              {mode === "no" && (
                <div className="chips">
                  {Object.entries(state.reasons).map(([k, v]) => (
                    <button key={k} className={tags.includes(k) ? "chip on" : "chip"} onClick={() => toggle(k)}>
                      <kbd>{k}</kbd> {v}
                    </button>
                  ))}
                </div>
              )}
              <input
                autoFocus={mode === "yes"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={1500}
                placeholder={mode === "yes" ? "What's good about it? (optional)" : "Anything else? (optional)"}
              />
              <div className="actions">
                <button className={mode} disabled={sending} onClick={() => save(mode)}>
                  Save {mode} <kbd>Enter</kbd>
                </button>
                <button className="quiet" onClick={() => setMode("card")}>
                  Cancel <kbd>Esc</kbd>
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        next &&
        state && (
          <div className="empty">
            {state.unranked > 0 ? (
              <p>
                {state.unranked} jobs aren't ranked yet.{" "}
                <button onClick={() => act(() => api.rank())}>Rank them</button>
              </p>
            ) : next.skipped > 0 ? (
              <p>
                Nothing new. You skipped {next.skipped}.{" "}
                <button onClick={() => act(() => api.clearSkips())}>Go through them again</button>
              </p>
            ) : (
              <p>Nothing waiting. New jobs come with the 7am run.</p>
            )}
          </div>
        )
      )}

      {state && (state.tasks.length > 0 || state.message || error || offline) && (
        <div className="status">
          {state.tasks.length > 0 && <p>Working: {state.tasks.join(", then ")}…</p>}
          {state.message && <p>{state.message}</p>}
          {error && <p className="err">{error}</p>}
          {offline && <p className="err">Lost the server: {offline}</p>}
        </div>
      )}
      {!state && (offline || error) && <p className="err">{offline || error} Is `jobbird serve` running?</p>}

      {state && state.yes.length > 0 && (
        <section className="yeses">
          <h3>Your recent yeses</h3>
          <ul>
            {state.yes.map((y) => (
              <li key={y.id}>
                <span>
                  {y.url ? (
                    <a href={y.url} target="_blank" rel="noreferrer">
                      {y.title}
                    </a>
                  ) : (
                    y.title
                  )}{" "}
                  at {y.company}
                </span>
                <CvLine cv={y.cv} make={() => act(() => api.makeCv(y.id))} />
              </li>
            ))}
          </ul>
          <p className="small">
            A tailored CV only reorders, trims and rewords your CV and facts note ({state.cv_model}, about $0.12 and a
            minute). Read every line before you send it.
          </p>
        </section>
      )}
    </main>
  );
}

function JobCard({ job, wildcard, full, setFull }: { job: Job; wildcard: boolean; full: boolean; setFull: (v: boolean) => void }) {
  const desc = (job.description ?? "").trim();
  const long = desc.length > PREVIEW;
  const facts = [
    `posted ${job.posted_at?.slice(0, 10) || "n/a"}`,
    job.applicants !== null ? `${job.applicants} applicants` : "",
    job.easy_apply ? "Easy Apply" : "",
    job.workplace?.replace(/_/g, " "),
    job.employment?.replace(/_/g, " "),
    job.salary,
  ].filter(Boolean);
  const band = job.score === null ? "" : job.score >= 70 ? "high" : job.score >= 40 ? "mid" : "low";
  return (
    <article className="card">
      {wildcard && <p className="wild">Wildcard: outside what you usually pick. Your answer tells jobbird whether to widen.</p>}
      <div className="head">
        <Logo key={job.id} src={job.company_logo} name={job.company} />
        <div>
          <h2>{job.title}</h2>
          <p className="company">
            {job.company} · {job.location || "location n/a"}
          </p>
        </div>
      </div>
      <p className="score">
        <b className={band}>{job.score ?? "--"}</b> {job.reason}
      </p>
      <p className="small">{facts.join(" · ")}</p>
      {job.url && (
        <p>
          <a href={job.url} target="_blank" rel="noreferrer">
            Open on LinkedIn <kbd>o</kbd>
          </a>
        </p>
      )}
      {desc && (
        <div className="desc">
          {full || !long ? desc : `${desc.slice(0, PREVIEW)}…`}
          {long && (
            <button className="link" onClick={() => setFull(!full)}>
              {full ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

// The company's logo from the link Apify gave, or its initial when there is none or the link has expired.
function Logo({ src, name }: { src: string; name: string }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return <img className="logo" src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  const initial = name.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
  return (
    <span className="logo initial" aria-hidden="true">
      {initial}
    </span>
  );
}

function CvLine({ cv, make }: { cv: Cv; make: () => void }) {
  if (cv.state === "making") {
    return <span className="small">Making the CV… (about a minute)</span>;
  }
  if (cv.state === "failed") {
    return (
      <span>
        <span className="err">{cv.error}</span> <button onClick={make}>Try again</button>
      </span>
    );
  }
  if (cv.state === "done") {
    const again = () => {
      if (window.confirm("Make this CV again? It costs about $0.12 and replaces the one you have.")) {
        make();
      }
    };
    return (
      <span className="files">
        {cv.files.pdf && (
          <a href={cv.files.pdf} target="_blank" rel="noreferrer">
            CV (PDF)
          </a>
        )}
        {cv.files.md && (
          <a href={cv.files.md} target="_blank" rel="noreferrer">
            CV text
          </a>
        )}
        {cv.files.report && (
          <a href={cv.files.report} target="_blank" rel="noreferrer">
            What changed
          </a>
        )}
        <button className="link" onClick={again}>
          Make again
        </button>
      </span>
    );
  }
  return <button onClick={make}>Make tailored CV</button>;
}
