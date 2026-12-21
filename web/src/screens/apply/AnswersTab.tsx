// The Answers tab: every answer with its source, a collapsible snippet of the ad, and the chat. Chat only proposes a
// change on an answer (Accept / Dismiss); nothing changes until the owner accepts. jobbird never sends anything.
import { useEffect, useRef, useState } from "react";
import type { Application, FormAnswer, JobView } from "../../model/types";
import { useApp } from "../../store";
import { hasCv, stageOf } from "../../store/slices/apply";
import { isPaused, taskFor } from "./actions";
import { adParas, sourceLabel } from "./parts";

function Field({ app, f, canEdit }: { app: Application; f: FormAnswer; canEdit: boolean }) {
  const { state, dispatch } = useApp();
  const src = sourceLabel(f.k, f.source, state.account.profile.facts);
  const need = src.none && !f.value.trim();
  const editing = canEdit && !f.locked && (state.apply.editing === f.k || need);
  const [draft, setDraft] = useState(f.value);
  const [err, setErr] = useState("");
  const change = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const id = `ans-${f.k}`;
  // The answer changed from outside (an accepted suggestion, the account): the editor shows the new value, even when
  // it's open, so an older draft is never saved over it. Opening the editor starts from the current value too.
  useEffect(() => {
    setDraft(f.value);
  }, [f.value, editing]);
  // After a save the editor closes: focus moves to this answer's Change button rather than being lost.
  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      change.current?.focus();
    }
  }, [editing]);
  const save = () => {
    if (!draft.trim()) {
      setErr("Type an answer first.");
      return;
    }
    setErr("");
    refocus.current = true;
    dispatch({ type: "apply/setAnswer", id: app.id, k: f.k, value: draft });
  };
  return (
    <div className={`field${need ? " is-need" : ""}`}>
      <div className="f-q" id={id}>
        {f.q}
      </div>
      {editing ? (
        <div className="f-edit">
          <input
            className="note"
            aria-labelledby={id}
            value={draft}
            placeholder="Type your answer"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              } else if (e.key === "Escape" && !need) {
                dispatch({ type: "apply/edit", k: null });
              }
            }}
            autoFocus={state.apply.editing === f.k}
          />
          <button className="s s-main" onClick={save}>
            Save
          </button>
          {!need && (
            <button className="s" onClick={() => dispatch({ type: "apply/edit", k: null })}>
              Cancel
            </button>
          )}
        </div>
      ) : (
        <div className="f-a">{f.value}</div>
      )}
      <div className="f-src">{err ? <span className="ap-err">{err}</span> : src.text}</div>
      {!editing && !f.locked && canEdit && (
        <button
          ref={change}
          className="s f-btn"
          onClick={() => {
            setDraft(f.value);
            dispatch({ type: "apply/edit", k: f.k });
          }}
        >
          Change
        </button>
      )}
      {f.proposal !== undefined && canEdit && (
        <div className="f-prop" role="group" aria-label={`Suggested change to ${f.q}`}>
          <span>
            jobbird suggests: <b>{f.proposal}</b>
          </span>
          <button className="s s-main" onClick={() => dispatch({ type: "apply/proposal", id: app.id, k: f.k, accept: true })}>
            Accept
          </button>
          <button className="s" onClick={() => dispatch({ type: "apply/proposal", id: app.id, k: f.k, accept: false })}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

function Chat({ app }: { app: Application }) {
  const { dispatch } = useApp();
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim()) {
      return;
    }
    dispatch({ type: "apply/chat", id: app.id, text });
    setText("");
  };
  return (
    <div className="chat">
      <h3>Ask jobbird to change something</h3>
      <p className="ap-hint">It suggests the change on the answer. Nothing changes until you accept it.</p>
      <div aria-live="polite">
        {app.chat.map((m, i) => (
          <p key={i} className={`msg${m.who === "you" ? " is-you" : ""}`}>
            {m.text}
          </p>
        ))}
      </div>
      <div className="f-edit">
        <input
          className="note"
          aria-label="Ask jobbird to change an answer"
          placeholder="Say I can start in January"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="s" onClick={send}>
          Ask
        </button>
      </div>
      <button
        className="g-link ac-facts"
        onClick={() => {
          dispatch({ type: "account/tab", tab: "cv" });
          dispatch({ type: "nav/view", view: "account" });
        }}
      >
        Your facts
      </button>
    </div>
  );
}

function AdPeek({ job }: { job: JobView }) {
  const { dispatch } = useApp();
  const paras = adParas(job.desc).filter((p) => !p.h);
  return (
    <details className="ad-peek">
      <summary>
        <span className="ad-peek-t">The job ad</span>
        <span className="ad-peek-line">{paras[0]?.t}</span>
      </summary>
      <div className="desc">
        {paras.slice(0, 2).map((p, i) => (
          <p key={i}>{p.t}</p>
        ))}
      </div>
      <button className="g-link" onClick={() => dispatch({ type: "apply/tab", tab: "job" })}>
        Read the whole ad
      </button>
    </details>
  );
}

export function AnswersTab({ app, job }: { app: Application; job: JobView }) {
  const { state } = useApp();
  const st = stageOf(app);
  const where = job.easy ? "LinkedIn" : "their site";
  if (!app.answers.length) {
    const busy = st === "drafting-answers";
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">{busy ? "Working out your answers." : "No answers yet."}</h2>
          <p>
            {busy
              ? "They'll appear here for you to check."
              : "jobbird reads the form and drafts every answer from your CV and facts. You check them, it fills the form, and you press Submit yourself."}
          </p>
          {!busy && <p className="ap-unlock">{hasCv(app) ? "Unlocks now: prepare the application from the bar below." : "Unlocks once there's a CV for this job, tailored or your own."}</p>}
        </div>
      </div>
    );
  }
  const filling = st === "filling";
  const paused = filling && isPaused(taskFor(state, app));
  const applied = st === "applied";
  // A paused fill can be changed, as the Browser tab says: the page takes the new answer when it carries on.
  const canEdit = (!filling || paused) && !applied && app.status !== "archived";
  return (
    <div className="article">
      <h2 className="jt f-title">Answers for {job.company}</h2>
      <p className="f-note">This form is on {where}. No cover letter: it doesn't ask for one.</p>
      <AdPeek job={job} />
      {filling && !paused && <p className="ap-unlock">jobbird is typing these into the form now. Pause it on the Browser tab to change one.</p>}
      {paused && <p className="ap-unlock">Paused. Change any answer here; jobbird types the new one when you carry on.</p>}
      {applied && <p className="ap-unlock">You've applied, so these are kept as they were sent.</p>}
      <div className="fields">
        {app.answers.map((f) => (
          <Field key={f.k} app={app} f={f} canEdit={canEdit} />
        ))}
      </div>
      {canEdit && <Chat app={app} />}
    </div>
  );
}
