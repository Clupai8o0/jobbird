// The gate: sign-in and first-run setup (a7 3888-4176). Each component renders the whole <div class="gate">:
// the wallpaper (the owner's pick "2", a long fade up the whole window), the card and its entrance motion.
// Mock: nothing leaves the browser. The backend calls mark where the server would be asked.
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type ReactNode, type RefObject } from "react";
import { useBackend } from "../../backend";
import { LEVELS, PLACES, TITLES } from "../../data/account";
import { credits } from "../../data/credits";
import type { SetupDraft } from "../../model/types";
import { useApp } from "../../store";
import { gateScreen, looksLikeEmail } from "../../store/slices/auth";
import { calm, morph } from "../../ui/motion";
import { Picks } from "../../ui/Picks";
import "./gate.css";

const GOOGLE = (
  <svg width="14" height="14" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.9 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.9c-.6 3-2.2 5.5-4.7 7.2l7.7 6c4.5-4.2 7-10.3 7-17.7z" />
    <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l8-6.2z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

const WREN_BODY = "M8 15C8 10.500 12 8 16.500 8c2.500 0 4.500 1 6 2.500l4.500 1-3.600 1.700C23 17.500 19.500 20 15.500 20 11 20 8 18.500 8 15z";
const WREN_TAIL = "M9.500 15 2 6.500l2.600-1.300L12 12z";
const WREN_WING = "M13 12c-.5-5 1.500-9 6-11 .5 4.500-.5 9-3 12.500z";
const FLIGHT = "M2,20 C16,2 40,2 56,20 C72,2 96,2 110,20";

// The entrance runs once per screen. After it, data-enter goes so a later change (an error line) doesn't slide in.
function useEnter(screen: string, enter: string): string | undefined {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSettled(screen), 1100);
    return () => clearTimeout(t);
  }, [screen]);
  return settled === screen || !enter ? undefined : enter;
}

// Each new gate screen puts focus on its first field, or on its heading so a screen reader reads where you are.
function useFirstFocus(box: RefObject<HTMLDivElement | null>, screen: string) {
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("[data-first]") ?? box.current?.querySelector<HTMLElement>("h2");
    el?.focus({ preventScroll: true });
  }, [box, screen]);
}

// ---------- Sign-in ----------

export function SignIn() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const auth = state.auth;
  const screen = gateScreen(auth);
  const enter = useEnter(screen, auth.enter);
  const box = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState(auth.signEmail);
  const [bad, setBad] = useState(false);
  useFirstFocus(box, screen);

  // A returning person goes straight to their jobs; a new one widens into setup.
  const signIn = (method: "Google" | "Email", address: string) => {
    backend.signIn(method, address).catch(() => {});
    const returning = auth.setupDone && (!address || address.toLowerCase() === state.account.account.email.toLowerCase());
    const go = () => dispatch({ type: "auth/signedIn", email: address, method });
    if (returning) {
      go();
    } else {
      morph("grow", go);
    }
  };

  const sendLink = (e: FormEvent) => {
    e.preventDefault();
    const v = email.trim();
    if (!looksLikeEmail(v)) {
      setBad(true);
      dispatch({ type: "auth/gateNote", text: v ? "That email doesn't look right." : "Enter your email address to get a link." });
      emailRef.current?.focus();
      return;
    }
    setBad(false);
    dispatch({ type: "auth/checkEmail", email: v });
  };

  // Look around with sample data: a preview link opened while signed out, which loads samples and saves nothing.
  const demo = () => {
    history.replaceState(null, "", "#today");
    location.reload();
  };

  return (
    <div className="gate" data-enter={enter} ref={box}>
      <div className="gate-panel">
        <div className="gate-fade" />
        <div className="gate-solid" key={screen}>
          <h1 className="wordmark">jobbird</h1>
          {screen === "check" ? (
            <>
              <h2 className="jt" tabIndex={-1}>
                Check your email
              </h2>
              <p className="g-sub">
                We sent a sign-in link to <b>{auth.signEmail}</b>. It works for 15 minutes.
              </p>
              <button className="b b-yes g-wide" onClick={() => signIn("Email", auth.signEmail)}>
                Demo: open the link
              </button>
              <p className="g-small">
                <button className="g-link" onClick={() => dispatch({ type: "auth/otherEmail" })}>
                  Use a different email
                </button>
              </p>
            </>
          ) : (
            <>
              <h2 className="jt" tabIndex={-1}>
                Sign in
              </h2>
              {auth.gateNote && (
                <p className="g-note" role="status" id="g-note">
                  {auth.gateNote}
                </p>
              )}
              <button className="b b-plain g-wide" onClick={() => signIn("Google", "")}>
                {GOOGLE}Continue with Google
              </button>
              <form className="g-form" noValidate onSubmit={sendLink}>
                <input
                  ref={emailRef}
                  className="note"
                  id="g-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  aria-label="Email"
                  aria-invalid={bad || undefined}
                  aria-describedby={bad && auth.gateNote ? "g-note" : undefined}
                  placeholder="Email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.currentTarget.value);
                    setBad(false);
                  }}
                />
                <button className="b b-yes g-wide" type="submit">
                  Continue with email
                </button>
              </form>
              <p className="g-small g-demo">
                <button onClick={demo}>Demo: look around as a sample person</button>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Setup ----------

const SAMPLE_CV = { cvFile: "Alex-Rivera-CV.pdf", cvSample: true };

export function Setup() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const auth = state.auth;
  const o = auth.draft;
  const step = auth.step;
  const screen = gateScreen(auth);
  const enter = useEnter(screen, auth.enter);
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const oldTop = useRef<number | null>(null);
  const [reading, setReading] = useState(false);
  const [factText, setFactText] = useState("");
  useFirstFocus(box, screen);

  // Steps differ in height. The card's top edge and the header travel to the new place instead of jumping (a7 slideCardEdge).
  useLayoutEffect(() => {
    const from = oldTop.current;
    oldTop.current = null;
    const el = card.current;
    if (from === null || !el || calm() || !el.animate || matchMedia("(max-width: 820px)").matches) {
      return;
    }
    const d = from - el.getBoundingClientRect().top;
    if (Math.abs(d) < 1) {
      return;
    }
    const timing = { duration: 340, easing: "cubic-bezier(.77, 0, .175, 1)" };
    el.classList.add("is-sliding");
    const slide = el.animate([{ clipPath: `inset(${d}px 0 0 0)` }, { clipPath: "inset(0 0 0 0)" }], timing);
    const clear = () => el.classList.remove("is-sliding");
    slide.finished.then(clear, clear);
    [box.current?.querySelector(".setup .gate-fade"), el.querySelector(".setup-top")].forEach((part) => {
      part?.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], timing);
    });
  }, [step]);

  // A wrong field gets focus and is marked, with the error read out.
  useEffect(() => {
    if (o?.errAt) {
      box.current?.querySelector<HTMLElement>(`[data-ob="${o.errAt}"]`)?.focus({ preventScroll: true });
    }
  }, [o?.err, o?.errAt]);

  // The reading state only plays out the mock; the real app shows it for as long as the server reads the CV.
  const doneReading = useRef<() => void>(() => {});
  useEffect(() => {
    if (!reading) {
      return;
    }
    const t = setTimeout(() => {
      setReading(false);
      doneReading.current();
    }, 950);
    return () => clearTimeout(t);
  }, [reading]);

  if (!o) {
    return null;
  }

  const patch = (p: Partial<SetupDraft>) => dispatch({ type: "auth/draft", patch: o.errAt && o.errAt in p ? { ...p, err: "", errAt: "" } : p });
  const goTo = (n: number, draft: SetupDraft) => {
    oldTop.current = card.current ? card.current.getBoundingClientRect().top : null;
    dispatch({ type: "auth/setupStep", step: n, draft });
  };
  const sampleFilled = (): SetupDraft => ({ ...o, ...SAMPLE_CV, name: o.name || "Alex Rivera", email: o.email || "alex@example.com", phone: o.phone || "0400 000 000" });
  doneReading.current = () => goTo(2, sampleFilled());
  const pickSample = () => {
    if (reading) {
      return;
    }
    if (calm()) {
      goTo(2, sampleFilled());
    } else {
      setReading(true);
    }
  };
  const facts = o.facts ?? [];
  const addFact = () => {
    const text = factText.trim();
    if (!text) {
      return facts;
    }
    setFactText("");
    const next = [...facts, text];
    patch({ facts: next });
    return next;
  };
  const next = () => {
    if (step === 2) {
      const noName = !o.name.trim();
      const noMail = !looksLikeEmail(o.email);
      const err = noName ? "Add your name." : noMail ? "Add an email address that looks right." : "";
      if (err) {
        patch({ err, errAt: noName ? "name" : "email" });
        return;
      }
      // A fact typed but not added yet still counts.
      goTo(3, { ...o, facts: addFact() });
      return;
    }
    goTo(step + 1, o);
  };
  const back = () => goTo(step - 1, { ...o, err: "", errAt: "" });
  const ready = o.titles.length > 0 && o.places.length > 0 && o.levels.length > 0;
  const finish = () => {
    if (!ready) {
      return;
    }
    backend.saveAccount({ name: o.name, email: o.email, titles: o.titles, places: o.places, levels: o.levels, words: o.words ?? "" }).catch(() => {});
    // The green card moves left and becomes the job list; the first search starts as the app opens.
    morph("app", () => {
      dispatch({ type: "nav/view", view: "today" });
      dispatch({ type: "auth/setupDone", draft: o });
    });
  };
  const toggle = (kind: "titles" | "places" | "levels") => (value: string, on: boolean) => patch({ [kind]: on ? [...o[kind], value] : o[kind].filter((x) => x !== value) });
  const field = (k: "name" | "email" | "phone" | "start") => ({
    "data-ob": k,
    value: o[k],
    "aria-invalid": o.errAt === k || undefined,
    "aria-describedby": o.errAt === k ? "ob-err" : undefined,
    onChange: (e: ChangeEvent<HTMLInputElement>) => patch({ [k]: e.currentTarget.value }),
  });

  const rules = state.credits.rules;
  let body: ReactNode;
  let bar: ReactNode;
  if (step === 1) {
    body = (
      <>
        <h2 className="jt" tabIndex={-1}>
          Add your CV
        </h2>
        <p className="g-sub">Every CV and form answer jobbird makes starts from this. It rewords and reorders, and never adds anything that isn't true.</p>
        {reading ? (
          <div className="drop is-reading" role="status">
            <span className="ob-doc" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <b>Reading the sample CV</b>
            <span>Your name, work, projects and skills</span>
          </div>
        ) : (
          <label className={o.cvFile ? "drop has-file" : "drop"}>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.txt,.md"
              data-first
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) {
                  patch({ cvFile: file.name, cvSample: false });
                }
              }}
            />
            {o.cvFile && (
              <svg className="ob-tick is-new" key={o.cvFile} viewBox="0 0 20 20" aria-hidden="true">
                <path pathLength={1} d="M4 10.500l4 4 8-9" />
              </svg>
            )}
            <b>{o.cvFile || "Choose your CV"}</b>
            <span>{o.cvFile ? "Choose a different file" : "PDF, Word or text"}</span>
          </label>
        )}
        <p className="g-small">Demo: your file stays on this computer and isn't read, so the next step starts empty. Use the sample CV to see it filled in.</p>
      </>
    );
    bar = (
      <>
        <span className="q" aria-live="polite">
          {reading ? "" : o.cvFile ? "Got it." : "Your CV comes first."}
        </span>
        <div className="acts">
          <button className="b b-plain" onClick={pickSample} disabled={reading}>
            Use a sample CV
          </button>
          <button className="b b-yes" onClick={next} disabled={!o.cvFile || reading}>
            Continue
          </button>
        </div>
      </>
    );
  } else if (step === 2) {
    body = (
      <>
        <h2 className="jt" tabIndex={-1}>
          Check what jobbird read
        </h2>
        <p className="g-sub">{o.cvSample ? "Fix anything wrong." : "Demo: this mockup can't read your file, so fill these in."} A CV can't answer everything a form asks, so a few questions follow.</p>
        {o.err && (
          <p className="ac-err g-err" role="alert" id="ob-err">
            {o.err}
          </p>
        )}
        <div className={o.cvSample ? "fields ob-read" : "fields"}>
          <label className="field ac-in">
            <span className="f-q">Full name</span>
            <input className="note" autoComplete="name" data-first {...field("name")} />
          </label>
          <label className="field ac-in">
            <span className="f-q">Email</span>
            <input className="note" type="email" autoComplete="email" {...field("email")} />
          </label>
          <label className="field ac-in">
            <span className="f-q">Mobile</span>
            <input className="note" autoComplete="tel" {...field("phone")} />
          </label>
          {o.cvSample && (
            <div className="field">
              <div className="f-q">Found in the sample CV</div>
              <div className="f-a">2 projects, 1 job, 1 degree. Python, React, Postgres.</div>
            </div>
          )}
          <label className="field ac-in">
            <span className="f-q">Do you have the right to work in Australia?</span>
            <select className="note" data-ob="rights" value={o.rights} onChange={(e) => patch({ rights: e.currentTarget.value as SetupDraft["rights"] })}>
              <option value="">Ask me on each form</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
          <label className="field ac-in">
            <span className="f-q">When can you start? (optional)</span>
            <input className="note" placeholder="Leave blank to be asked on each form" {...field("start")} />
          </label>
          <div className="field ac-in ob-facts">
            <span className="f-q" id="ob-facts-q">
              Anything else that's true (optional)
            </span>
            {facts.length > 0 && (
              <ul className="ob-factlist" aria-labelledby="ob-facts-q">
                {facts.map((f, i) => (
                  <li key={`${i}:${f}`}>
                    <span>{f}</span>
                    <button className="s" aria-label={`Remove: ${f}`} onClick={() => patch({ facts: facts.filter((_, j) => j !== i) })}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="f-edit ac-add"
              onSubmit={(e) => {
                e.preventDefault();
                addFact();
              }}
            >
              <input className="note" maxLength={200} aria-labelledby="ob-facts-q" placeholder="I have a full driver's licence" value={factText} onChange={(e) => setFactText(e.currentTarget.value)} />
              <button className="s s-main" type="submit">
                Add
              </button>
            </form>
            <span className="f-src">A course, a licence or a skill your CV leaves out. CVs and answers can use it.</span>
          </div>
        </div>
      </>
    );
    bar = (
      <>
        <button className="b b-ghost" onClick={back}>
          Back
        </button>
        <div className="acts">
          <button className="b b-yes" onClick={next}>
            Looks right
          </button>
        </div>
      </>
    );
  } else {
    const allowance = state.credits.allowance;
    body = (
      <>
        <h2 className="jt" tabIndex={-1}>
          What are you looking for?
        </h2>
        <p className="g-sub">This is where jobbird starts. It learns the rest from your yes and no answers.</p>
        <h3 className="ac-h">Jobs</h3>
        <Picks label="Jobs" options={TITLES} chosen={o.titles} onToggle={toggle("titles")} tap />
        <h3 className="ac-h">Where</h3>
        <Picks label="Where" options={PLACES} chosen={o.places} onToggle={toggle("places")} tap />
        <h3 className="ac-h">Level</h3>
        <Picks label="Level" options={LEVELS} chosen={o.levels} onToggle={toggle("levels")} tap />
        <h3 className="ac-h">In your own words</h3>
        <label className="field ac-in">
          <span className="f-q">What do you want from your next job? (optional)</span>
          <textarea className="note ac-area" rows={2} maxLength={1000} placeholder="Small teams, real users, no consulting" value={o.words ?? ""} onChange={(e) => patch({ words: e.currentTarget.value })} />
          <span className="f-src">jobbird reads this every morning and never changes it.</span>
        </label>
        <h3 className="ac-h">Before you start</h3>
        <p className="g-sub g-tight">Your CV, facts and own words go to the AI service that scores jobs. The job listings service only sees your search choices.</p>
        <p className="g-sub ob-cost">
          This first search uses {credits(rules.search)} of your {allowance} free this month. A tailored CV uses {rules.cv}, preparing an application {rules.fill}, finding people at a company {rules.people}. Sorting jobs is free.
        </p>
      </>
    );
    bar = (
      <>
        <button className="b b-ghost" onClick={back}>
          Back
        </button>
        <div className="acts">
          {!ready && (
            <span className="q" role="status">
              Pick at least one of each.
            </span>
          )}
          <button className="b b-yes" onClick={finish} disabled={!ready}>
            Find my first jobs<span className="cost">{credits(rules.search)}</span>
          </button>
        </div>
      </>
    );
  }

  const hop = auth.stepFrom !== step;
  const flightStyle = { "--from": (auth.stepFrom - 1) / 2, "--at": (step - 1) / 2 } as CSSProperties;

  return (
    <div className="gate" data-enter={enter} ref={box}>
      <div className="setup">
        <div className="gate-fade" />
        <div className="setup-solid" ref={card}>
          <div className="setup-top">
            <h1 className="wordmark">jobbird</h1>
            <span className="setup-prog">
              <span className={hop ? "ob-flight is-hop" : "ob-flight"} style={flightStyle} key={step} aria-hidden="true">
                <svg className="line" viewBox="0 0 112 24" width="112" height="24">
                  <path className="sky" d={FLIGHT} />
                  <path className="flown" pathLength={1} d={FLIGHT} />
                </svg>
                <svg className="ob-wren" viewBox="0 0 32 24">
                  <path fill="currentColor" d={WREN_BODY} />
                  <path fill="currentColor" d={WREN_TAIL} />
                  <path className="wing" fill="currentColor" d={WREN_WING} />
                </svg>
              </span>
              <span className="g-step">Step {step} of 3</span>
            </span>
          </div>
          <div className="setup-body">
            <div className="setup-in" key={step}>
              {body}
            </div>
          </div>
          <div className="setup-dock">
            <div className="dock-in">
              <div className="bar setup-bar">{bar}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
