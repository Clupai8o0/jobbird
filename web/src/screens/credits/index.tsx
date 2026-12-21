// Credits: what this month still pays for, the balance, prices, the morning search and the log (a7 937-955,
// 1003-1014, 3106-3136), with decision 13 applied: lead with what the credits buy, show every ledger row
// (refunds are their own rows; nothing is deleted), and "Ask for more" takes a reason and shows that it's waiting.
// Every number here is a sum over the ledger: no balance is stored anywhere.
import { useEffect, useRef, useState } from "react";
import { ME, REFILL, TODAY, WORK, credits } from "../../data/credits";
import type { LedgerRow, WorkAction } from "../../model/types";
import { useApp } from "../../store";
import { leftFor, limitOf, myAnswer, myRequest, myRows } from "../../store/slices/credits";
import { useBackend } from "../../backend";
import { useBodyData } from "../../shell/useBodyData";
import "./credits.css";

const PRICED: { k: WorkAction; name: string; per: string }[] = [
  { k: "search", name: WORK.search.name, per: WORK.search.per },
  { k: "cv", name: WORK.cv.name, per: WORK.cv.per },
  { k: "fill", name: "Preparing and filling an application", per: WORK.fill.per },
  { k: "people", name: WORK.people.name, per: WORK.people.per },
];
const AMOUNTS = [25, 50, 100];
const SHOW = 12;

// Days from today to the refill, both "D Mon" in the same sample month or the next.
function daysToRefill() {
  const [d1, m1] = TODAY.split(" ");
  const [d2, m2] = REFILL.split(" ");
  return m1 === m2 ? +d2 - +d1 : 31 - +d1 + +d2;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

// "About 12 CVs or 40 searches left": what the balance buys, in things rather than credits.
export function buysLine(left: number, rules: Record<WorkAction, number>) {
  if (left <= 0) {
    return `Nothing left until ${REFILL}`;
  }
  const cvs = rules.cv > 0 ? Math.floor(left / rules.cv) : null;
  const searches = rules.search > 0 ? Math.floor(left / rules.search) : null;
  if (cvs === 0 && searches) {
    return `About ${many(searches, "search", "searches")} left, not enough for a CV`;
  }
  const parts = [cvs !== null && `${many(cvs, "CV", "CVs")}`, searches !== null && many(searches, "search", "searches")].filter(Boolean);
  return parts.length ? `About ${parts.join(" or ")} left` : `${credits(left)} left`;
}

const signed = (n: number) => (n > 0 ? `-${n}` : `+${-n}`);

function rowWhat(r: LedgerRow, all: LedgerRow[]) {
  if (r.refundOf !== undefined) {
    const of = all.find((x) => x.id === r.refundOf);
    return { label: r.label, note: of ? `Gives back the ${of.day} charge for ${of.label.toLowerCase()}.` : "" };
  }
  if (r.mock) {
    return { label: r.label, note: "Demo row." };
  }
  return { label: r.label, note: "" };
}

export function Sheet() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const s = state.credits;
  const left = leftFor(s, ME);
  const limit = limitOf(s, ME);
  const rows = myRows(s);
  const asked = myRequest(s);
  const answer = myAnswer(s);
  const flash = state.nav.flash;
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [amount, setAmount] = useState(50);
  const [why, setWhy] = useState("");
  const whyRef = useRef<HTMLInputElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  useBodyData({ foot: flash ? "flash" : "none", asked: asked ? "1" : "0" });

  useEffect(() => {
    if (asking) {
      whyRef.current?.focus();
    } else if (wasAsking.current) {
      askRef.current?.focus();
    }
    wasAsking.current = asking;
  }, [asking]);

  const running = state.work.tasks.some((t) => t.kind === "run" && (t.status === "running" || t.status === "queued"));
  const days = daysToRefill();
  const reserve = s.morning ? days * s.rules.search : 0;
  const afterSearch = Math.max(0, left - reserve);
  const shown = [...rows].reverse();
  const visible = all ? shown : shown.slice(0, SHOW);

  const send = () => {
    dispatch({ type: "credits/ask", amount, why });
    void backend.askForCredits(amount, why.trim());
    setAsking(false);
    setWhy("");
  };

  let bar: React.ReactNode;
  if (asked) {
    bar = (
      <>
        <span className="q" role="status">
          You asked for {asked.amount} more{asked.day ? ` on ${asked.day}` : ""}. Waiting for an answer; they'll show up in your log.
        </span>
        <div className="acts">
          <button className="b b-ghost" onClick={() => dispatch({ type: "credits/cancelAsk" })}>
            Take back
          </button>
        </div>
      </>
    );
  } else if (asking) {
    bar = (
      <form
        className="askform"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setAsking(false);
          }
        }}
      >
        <label className="ask-amount">
          How many
          <select value={amount} onChange={(e) => setAmount(+e.target.value)}>
            {AMOUNTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="ask-why">
          <span>Why (the admin reads this)</span>
          <input ref={whyRef} className="note" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Optional. For example: three applications due this week" />
        </label>
        <div className="acts">
          <button type="button" className="b b-ghost" onClick={() => setAsking(false)}>
            Cancel
          </button>
          <button type="submit" className="b b-yes">
            Send request
          </button>
        </div>
      </form>
    );
  } else {
    const told = answer ? (answer.approved ? `You got ${answer.amount} more on ${answer.answered}.` : `Your request for ${answer.amount} more was declined on ${answer.answered}.`) : "Need more before the refill?";
    bar = (
      <>
        <span className="q">{told}</span>
        <div className="acts">
          <button ref={askRef} className="b b-yes" onClick={() => setAsking(true)}>
            {answer ? "Ask again" : "Ask for more credits"}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="panehead" />
      <div className="learned" role="region" tabIndex={0} aria-label="Credits">
        <div className="credits-in">
          <h2 className="jt">{buysLine(left, s.rules)}</h2>
          <p className="cr-bal">
            <b>{credits(left)}</b> of {limit} left. They refill to {s.allowance} on {REFILL}. Unused credits don't carry over.
          </p>
          <div className="creditmeter" role="img" aria-label={`${left} of ${limit} credits left`}>
            <i style={{ width: `${Math.min(100, (left / Math.max(limit, 1)) * 100)}%` }} />
          </div>
          {s.morning && left > 0 && (
            <p className="cr-reserve">
              The morning search uses about {credits(Math.min(left, reserve))} before {REFILL}
              {s.rules.cv > 0 ? `, which leaves enough for about ${many(Math.floor(afterSearch / s.rules.cv), "CV", "CVs")}.` : "."}
            </p>
          )}
          <h3>What uses credits</h3>
          <ul className="pricelist">
            {PRICED.map((p) => (
              <li key={p.k}>
                <span>
                  {p.name} <small>{p.per}</small>
                </span>
                <span className="p-c">{credits(s.rules[p.k])}</span>
              </li>
            ))}
          </ul>
          <p className="freeline">Free: sorting jobs, what jobbird learns, changing answers, opening jobs on LinkedIn. If the truth check stops a CV, the credits come back.</p>
          <h3>Morning search</h3>
          <p className="morningline">
            <span>
              {s.morning
                ? `Morning search is on. It uses ${credits(s.rules.search)} each day it runs.`
                : running
                  ? "Morning search is off from tomorrow. Today's search is finishing."
                  : "Morning search is off. No credits are used and no new jobs arrive."}
            </span>
            <button className="s" onClick={() => dispatch({ type: "credits/morning", on: !s.morning })} aria-pressed={s.morning}>
              {s.morning ? "Turn off" : "Turn on"}
            </button>
          </p>
          <h3>Your log</h3>
          <p className="cr-lognote">Every charge and refund, newest first. Rows are never changed or removed: a refund is a row of its own.</p>
          {rows.length === 0 ? (
            <p className="cr-empty">Nothing yet. Charges show up here as soon as work starts.</p>
          ) : (
            <ul data-list="activity">
              {visible.map((r) => {
                const w = rowWhat(r, s.ledger);
                return (
                  <li key={r.id} className={r.credits < 0 ? "is-in" : undefined}>
                    <span className="a-day">{r.day}</span>
                    <span className="a-what">
                      {w.label}
                      {w.note && <small>{w.note}</small>}
                    </span>
                    <span className="a-n" aria-label={r.credits < 0 ? `plus ${-r.credits}` : `minus ${r.credits}`}>
                      {signed(r.credits)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {shown.length > SHOW && (
            <button className="s cr-more" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? "Show the latest 12" : `Show all ${shown.length}`}
            </button>
          )}
        </div>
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
