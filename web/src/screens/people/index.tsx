// People: who's worth knowing at each saved job's company (a7 935, 2446-2592), with decision 11 applied: every card
// cites the public work fact and where it came from, talking points are questions tied to one fact, guesses are
// labelled as guesses, and the owner's own outreach is a dated log.
// Hard rules: never act on LinkedIn, never write the message (questions and advice only), no photos (initials).
import { useEffect, useRef, useState } from "react";
import { PLANS } from "../../data/plans";
import { PPL_GROUPS, PPL_WHAT, initialsOf, peopleFor } from "../../data/people";
import { credits } from "../../data/credits";
import type { CompanyMap, Person, PersonKind } from "../../model/types";
import { useApp } from "../../store";
import { blockReason, leftFor } from "../../store/slices/credits";
import { jobsAt, outreachTo, peopleCompanies } from "../../store/slices/people";
import { useBackend } from "../../backend";
import { useBodyData } from "../../shell/useBodyData";
import { useScreenKeys } from "../../shell/keys";
import { useRails } from "../../shell/useRails";
import { Logo } from "../../ui/Logo";
import { ME } from "../../data/credits";
import "./people.css";

const KINDS = Object.keys(PPL_GROUPS) as PersonKind[];

// "6 Nov" from an ISO time.
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short" });

const firstName = (p: Person) => p.name.split(" ")[0];
const isSample = (p: Person) => !p.url || p.url.includes("/in/sample-");

function statusOf(map: CompanyMap | undefined, reached: number) {
  if (!map) {
    return "Not looked up";
  }
  if (map.state !== "done") {
    return "Looking up";
  }
  const n = `${map.people.length} ${map.people.length === 1 ? "person" : "people"}`;
  return reached ? `${n}, ${reached} reached out` : n;
}

export function ListHead() {
  const { state } = useApp();
  const n = peopleCompanies(state).length;
  return (
    <>
      <h2>People</h2>
      <span>
        {n} {n === 1 ? "company" : "companies"}
      </span>
    </>
  );
}

export function List() {
  const { state, dispatch } = useApp();
  const listMin = useRails().listMin;
  const list = peopleCompanies(state);
  if (!list.length) {
    return <p className="emptyline ppl-emptyline">Companies of jobs you save show up here.</p>;
  }
  return (
    <div className="rows-in" data-list="people">
      {list.map((c) => {
        const jobs = jobsAt(state, c);
        const reached = new Set(state.people.outreach.filter((o) => o.company === c).map((o) => o.personId)).size;
        const on = state.people.sel === c;
        return (
          <button
            key={c}
            type="button"
            className={on ? "row is-sel" : "row"}
            aria-current={on ? "true" : undefined}
            title={listMin ? c : undefined}
            onClick={() => {
              dispatch({ type: "nav/flash", text: "" });
              dispatch({ type: "people/select", company: c });
            }}
          >
            <Logo name={c} src={jobs[0]?.logo} />
            <span className="st" />
            <span className="tx">
              <b>{c}</b>
              <small>
                {jobs[0]?.main ?? ""}
                {jobs.length > 1 ? `, +${jobs.length - 1} more` : ""}
              </small>
              <em>{statusOf(state.people.maps[c], reached)}</em>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Sheet() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const c = state.people.sel;
  const map = c ? state.people.maps[c] : undefined;
  const open = map?.state === "done" ? map.people.find((p) => p.id === map.open) ?? null : null;
  const flash = state.nav.flash;
  const [logging, setLogging] = useState<string | null>(null); // person id whose outreach note is open
  const [note, setNote] = useState("");
  const noteRef = useRef<HTMLInputElement>(null);
  const backTo = useRef<string | null>(null);

  useBodyData({ foot: flash ? "flash" : "none" });

  // A different company or person closes the note line.
  useEffect(() => {
    setLogging(null);
    setNote("");
  }, [c, open?.id]);
  useEffect(() => {
    if (logging) {
      noteRef.current?.focus();
    } else if (backTo.current) {
      document.querySelector<HTMLButtonElement>(`[data-act="${backTo.current}"]`)?.focus();
      backTo.current = null;
    }
  }, [logging]);

  const openOnLinkedIn = () => {
    if (!open) {
      return;
    }
    if (isSample(open)) {
      dispatch({ type: "nav/flash", text: `Sample person: the real app opens ${open.name}'s public LinkedIn profile in a new tab. Anything you do there is yours.` });
      return;
    }
    window.open(open.url, "_blank", "noopener,noreferrer");
  };

  const find = () => {
    if (!c || map) {
      return;
    }
    const why = blockReason(state.credits, "people");
    if (why) {
      return;
    }
    dispatch({ type: "credits/spend", action: "people", label: `People at ${c}` });
    dispatch({ type: "people/find", company: c });
    const plan = PLANS.people(c);
    const n = peopleFor(c).length;
    dispatch({ type: "work/enqueue", kind: "people", plan: { ...plan, steps: plan.steps.map((st) => (st.of ? { ...st, of: n } : st)), done: `Found ${n} ${n === 1 ? "person" : "people"} at ${c}.` }, arg: c, paid: true });
    void backend.findPeople(c);
  };

  const saveOutreach = () => {
    if (!c || !logging) {
      return;
    }
    const text = note.trim().slice(0, 500);
    dispatch({ type: "people/logOutreach", entry: { id: `o-${Date.now()}`, company: c, personId: logging, at: new Date().toISOString(), note: text } });
    void backend.logOutreach(c, logging, text);
    backTo.current = "person-reached";
    setLogging(null);
    setNote("");
  };

  const cancelOutreach = () => {
    backTo.current = "person-reached";
    setLogging(null);
    setNote("");
  };

  useScreenKeys((e, typing) => {
    if (typing) {
      if (e.target === noteRef.current) {
        if (e.key === "Enter") {
          e.preventDefault();
          saveOutreach();
          return true;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          cancelOutreach();
          return true;
        }
      }
      return false;
    }
    if (e.repeat) {
      return false;
    }
    const key = e.key.toLowerCase();
    const arrow = e.key === "ArrowDown" || e.key === "ArrowUp";
    // Arrows inside the sheet scroll it (a7 2400); j/k always move between companies.
    if (arrow && e.target instanceof Element && e.target.closest(".learned")) {
      return false;
    }
    if (key === "j" || key === "k" || arrow) {
      e.preventDefault();
      dispatch({ type: "nav/flash", text: "" });
      dispatch({ type: "people/move", step: key === "j" || e.key === "ArrowDown" ? 1 : -1 });
      return true;
    }
    if (key === "o" && open) {
      e.preventDefault();
      openOnLinkedIn();
      return true;
    }
    return false;
  });

  const task = c ? state.work.tasks.find((t) => t.kind === "people" && t.arg === c && t.status !== "done" && t.status !== "cancelled") : undefined;

  let body: React.ReactNode;
  let bar: React.ReactNode;
  if (!c) {
    body = (
      <>
        <h2 className="jt">No companies yet</h2>
        <p className="ppl-intro">Say yes to a job in Today and its company comes here.</p>
      </>
    );
    bar = (
      <div className="acts">
        <button className="b b-yes" onClick={() => dispatch({ type: "nav/view", view: "today" })}>
          Go to Today
        </button>
      </div>
    );
  } else if (!map || map.state !== "done") {
    const jobs = jobsAt(state, c);
    body = (
      <>
        <h2 className="jt">People at {c}</h2>
        <p className="ppl-intro">See who works there and what you could ask them. You write and send anything yourself.</p>
        <div className="ppl-what">
          {KINDS.map((k) => (
            <div key={k}>
              <b>{PPL_GROUPS[k]}</b>
              <span>{PPL_WHAT[k]}</span>
            </div>
          ))}
        </div>
        <p className="ppl-covers">
          One lookup covers {jobs.length > 1 ? `all ${jobs.length} of your saved jobs here` : "every job you save here"}. It reads public work info only: titles, teams, time there.
        </p>
      </>
    );
    bar = map ? <LookingUp task={task} /> : <FindBar onFind={find} />;
  } else {
    const jobs = jobsAt(state, c);
    const mine = state.people.outreach.filter((o) => o.company === c);
    body = (
      <>
        <h2 className="jt">People at {c}</h2>
        <p className="ppl-sample">
          {map.people.length} {map.people.length === 1 ? "person" : "people"}, public work info only{map.fetched ? `, looked up ${map.fetched}` : ""}.
          {jobs.length > 1 ? ` Covers your ${jobs.length} saved jobs here.` : ""} Sample people, made up for this demo.
        </p>
        {map.people.length === 0 && <p className="ppl-intro">No public profiles turned up at {c}.</p>}
        {KINDS.map((k) => {
          const group = map.people.filter((p) => p.kind === k);
          return group.length ? (
            <section key={k}>
              <h3 className="ppl-group">{PPL_GROUPS[k]}</h3>
              <div className="ppl-list">
                {group.map((p) => (
                  <PersonCard key={p.id} p={p} company={c} isOpen={map.open === p.id} />
                ))}
              </div>
            </section>
          ) : null;
        })}
        {mine.length > 0 && (
          <section className="ppl-yours">
            <h3 className="ppl-group">What you've done here</h3>
            <ul>
              {[...mine].reverse().map((o) => (
                <li key={o.id}>
                  <span className="a-day">{dayOf(o.at)}</span>
                  <span>
                    You reached out to {map.people.find((p) => p.id === o.personId)?.name ?? "someone"}
                    {o.note ? `: ${o.note}` : "."}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
    if (open && logging === open.id) {
      bar = (
        <>
          <label className="say ppl-notelabel" htmlFor="ppl-note">
            You reached out to {firstName(open)}. Note for yourself:
          </label>
          <input
            id="ppl-note"
            ref={noteRef}
            className="note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional. How, and what about. Enter saves"
          />
          <div className="acts">
            <button className="b b-ghost" onClick={cancelOutreach}>
              Cancel
            </button>
            <button className="b b-yes" onClick={saveOutreach}>
              Save
            </button>
          </div>
        </>
      );
    } else if (open) {
      bar = (
        <div className="acts">
          <button className="b b-plain" data-act="person-reached" onClick={() => setLogging(open.id)}>
            I've reached out
          </button>
          <button className="b b-yes" data-act="person-open" onClick={openOnLinkedIn}>
            Open {firstName(open)} on LinkedIn <kbd>O</kbd>
          </button>
        </div>
      );
    } else {
      bar = <span className="q">Pick someone to see what you could ask.</span>;
    }
  }

  return (
    <>
      <div className="panehead" />
      <div className="learned" role="region" tabIndex={0} aria-label="People at this company" key={c ?? ""}>
        <div className="inner">{body}</div>
      </div>
      <div className="dock">
        <div className="dock-in">
          <div className="foot" aria-live="polite">
            <span className="say foot-flash">{flash}</span>
          </div>
          <div className="bar" aria-live="polite">
            {bar}
          </div>
        </div>
      </div>
    </>
  );
}

// The Find button with its price, or why it can't run.
function FindBar({ onFind }: { onFind: () => void }) {
  const { state, dispatch } = useApp();
  const price = state.credits.rules.people;
  const why = blockReason(state.credits, "people");
  if (why === "short") {
    const asked = state.credits.requests.some((r) => r.user === ME);
    return (
      <>
        <span className="q">
          {asked ? "You asked for more credits. This unlocks once they're approved." : `This needs ${credits(price)}. You have ${leftFor(state.credits, ME)}.`}
        </span>
        <div className="acts">
          <button className="b b-plain" onClick={() => dispatch({ type: "nav/view", view: "credits" })}>
            {asked ? "See Credits" : "Ask for more credits"}
          </button>
        </div>
      </>
    );
  }
  if (why) {
    return <span className="q">{why === "paused" ? "Your account is paused, so paid work is off." : "jobbird has paused paid work for now. Sorting and reading still work."}</span>;
  }
  return (
    <>
      <span className="q ppl-q">Looks up public profiles once, then keeps them.</span>
      <div className="acts">
        <button className="b b-yes" onClick={onFind}>
          Find people<span className="cost">{credits(price)}</span>
        </button>
      </div>
    </>
  );
}

function LookingUp({ task }: { task?: { status: string; why: string } }) {
  if (task && (task.status === "failed" || task.status === "blocked")) {
    return (
      <span className="q q-err" role="status">
        The lookup stopped: {task.why || "something went wrong"}. You can retry it from the menu.
      </span>
    );
  }
  return (
    <span className="q" role="status">
      {task?.status === "running" ? "Looking them up. You can keep working." : "Waiting its turn. You can keep working."}
    </span>
  );
}

function PersonCard({ p, company, isOpen }: { p: Person; company: string; isOpen: boolean }) {
  const { state, dispatch } = useApp();
  const log = outreachTo(state.people, company, p.id);
  const fact = (id: string) => p.facts.find((f) => f.id === id);
  const last = log[log.length - 1];
  return (
    <div className={isOpen ? "ppl-item is-open" : "ppl-item"}>
      <button
        className="person"
        type="button"
        data-kind={p.kind}
        aria-expanded={isOpen}
        onClick={() => {
          dispatch({ type: "nav/flash", text: "" });
          dispatch({ type: "people/open", personId: p.id });
        }}
      >
        <span className="face" aria-hidden="true">
          {initialsOf(p.name)}
        </span>
        <b>{p.name}</b>
        <small>
          {p.title}, {p.since}
        </small>
        {last && <em>Reached out {dayOf(last.at)}</em>}
      </button>
      {isOpen && (
        <div className="ppl-more">
          <p>
            {p.why}{" "}
            {p.basisFrom && <span className="ppl-basis">{p.basis === "inferred" ? `A guess from ${p.basisFrom}.` : `From ${p.basisFrom}.`}</span>}
          </p>
          <h4>What jobbird read</h4>
          <ul className="ppl-facts">
            {p.facts.map((f) => (
              <li key={f.id}>
                {f.text}
                {f.source && (
                  <small>
                    From {f.source}
                    {f.fetched ? `, read ${f.fetched}` : ""}.
                  </small>
                )}
              </li>
            ))}
          </ul>
          <h4>Questions you could ask</h4>
          <ul className="ppl-facts">
            {p.talk.map((t) => (
              <li key={t.text}>
                {t.text}
                {fact(t.factId) && <small>Because: {fact(t.factId)?.text}.</small>}
              </li>
            ))}
          </ul>
          <h4>Before you reach out</h4>
          <p>{p.advice} You write and send it yourself.</p>
          <h4>Your record</h4>
          {log.length ? (
            <ul className="ppl-log">
              {log.map((o) => (
                <li key={o.id}>
                  <span className="a-day">{dayOf(o.at)}</span>
                  <span className="ppl-lognote">{o.note || "You reached out."}</span>
                  <button className="s s-tiny" onClick={() => dispatch({ type: "people/removeOutreach", id: o.id })} aria-label={`Remove the ${dayOf(o.at)} entry`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ppl-none">Nothing yet. If you contact {firstName(p)} yourself, press "I've reached out" to keep a note.</p>
          )}
        </div>
      )}
    </div>
  );
}
