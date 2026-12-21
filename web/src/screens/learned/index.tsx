// Learned: what jobbird has noticed from the answers, what backs each line, and the rules the owner set (a7 959-967,
// askbar 1015-1021). The question is asked on Today first (decision 14); it also waits here until answered.
import { day } from "../../data/jobs";
import { useBodyData } from "../../shell/useBodyData";
import { useApp } from "../../store";
import { groupOf, leanEvidence, type LearnRule } from "../../store/slices/learned";
import { evidenceLine, names, useQuestion } from "./question";
import "./learned.css";

function Backing({ line }: { line: string }) {
  const { state } = useApp();
  const ev = leanEvidence(state, line);
  // A lean rests on the Yes answers it describes; No answers to the same kind of job only count against it.
  const lead = ev.yes.length ? `You said yes to ${names(state, ev.yes)}.` : ev.setup;
  const against = ev.yes.length && ev.no.length ? ` Against it: you said no to ${names(state, ev.no)}.` : "";
  return (
    <small className="backing">
      {lead}
      {against}
    </small>
  );
}

function Rule({ rule }: { rule: LearnRule }) {
  const { state, dispatch } = useApp();
  const g = groupOf(rule.group);
  const plural = g?.plural ?? rule.group;
  return (
    <li className={state.learned.newRule === rule.id ? "rule is-new" : "rule"}>
      <div className="rule-tx">
        <span>{rule.stop ? `Stop showing ${plural}` : `Keep showing ${plural}`}</span>
        <small className="backing">
          {evidenceLine(state, rule.evidence)} You chose this on {day(rule.at.slice(0, 10))}.
        </small>
      </div>
      <button className="s" onClick={() => dispatch({ type: "learned/undoRule", id: rule.id })} aria-label={`Undo: ${rule.stop ? "stop" : "keep"} showing ${plural}`}>
        Undo
      </button>
    </li>
  );
}

export function Sheet() {
  const { state } = useApp();
  const l = state.learned;
  const q = useQuestion();
  useBodyData({ question: q ? "1" : "0", foot: "none" });

  return (
    <>
      <div className="learned" tabIndex={0} aria-label="What jobbird has learned">
        <div className="inner">
          <h2 className="jt">What jobbird has learned</h2>
          <p>It reads your yes and no answers. This shapes tomorrow's picks.</p>
          <h3>So far</h3>
          {l.noticed.length === 0 ? (
            <p className="f-note">Nothing yet. Answer a few jobs and what jobbird notices shows up here.</p>
          ) : (
            <ul data-list="noticed" aria-live="polite">
              {l.noticed.map((line) => (
                <li key={line} className={line === l.newNoticed ? "is-new" : ""}>
                  {line}
                  <Backing line={line} />
                </li>
              ))}
            </ul>
          )}
          <h3>Your rules</h3>
          {l.rules.length === 0 ? (
            <p className="f-note">None yet. When your answers point one way, jobbird asks on Today, and your answer shows up here.</p>
          ) : (
            <ul className="rules" aria-live="polite">
              {l.rules.map((r) => (
                <Rule key={r.id} rule={r} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {q && (
        <div className="dock">
          <div className="dock-in">
            <div className="bar askbar" role="group" aria-label={q.title}>
              <span className="q">
                {q.title} <span className="q-ev">{q.line}</span>
              </span>
              <div className="acts">
                <button className="b b-plain" onClick={() => q.answer(false)}>
                  No, keep them
                </button>
                <button className="b b-yes" onClick={() => q.answer(true)}>
                  Yes, stop
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
