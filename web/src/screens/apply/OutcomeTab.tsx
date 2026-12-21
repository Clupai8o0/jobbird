// The Outcome tab (replaces the mockup's Replies): a follow-up date and the owner's own result. Gmail watching is
// optional and off by default; matched emails only suggest a result, which the owner confirms. No reply or write box:
// jobbird never writes to the company.
import { RESULT_LABEL, gmailLink } from "../../data/apply";
import type { Application, JobView, OutcomeResult } from "../../model/types";
import { useApp } from "../../store";
import { addDays, stageOf } from "../../store/slices/apply";
import { Icon } from "../../ui/Icon";
import { fmtDay } from "./parts";

const RESULTS: OutcomeResult[] = ["waiting", "interview", "offer", "no"];

export function OutcomeTab({ app, job }: { app: Application; job: JobView }) {
  const { state, dispatch } = useApp();
  const watch = state.account.account.watchMail;
  const archived = app.status === "archived";

  if (stageOf(app) !== "applied" || !app.appliedAt) {
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">Nothing to track yet.</h2>
          <p>After you apply, set a follow-up date and note what happened here. jobbird never writes to {job.company}.</p>
          <p className="ap-unlock">Unlocks once you've applied, through jobbird's fill or by yourself.</p>
          {!archived && (
            <div className="ap-tools">
              <button className="s" onClick={() => dispatch({ type: "apply/selfApplied", id: app.id })}>
                I applied myself
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const followUp = app.followUp ?? addDays(app.appliedAt, 7);
  const result = app.result ?? "waiting";
  const replies = [...app.replies].reverse();
  const more = app.replies.length <= 3;
  const name = `result-${app.id}`;

  return (
    <div className="article">
      <h2 className="jt f-title">Outcome at {job.company}</h2>
      <p className="f-note">You applied on {fmtDay(app.appliedAt)}.</p>

      <div className="oc-grid">
        <div className="oc-block">
          <label className="f-q" htmlFor={`fu-${app.id}`}>
            Follow up on
          </label>
          <input
            id={`fu-${app.id}`}
            className="note oc-date"
            type="date"
            value={followUp}
            disabled={archived}
            onChange={(e) => e.target.value && dispatch({ type: "apply/followUp", id: app.id, date: e.target.value })}
          />
          <p className="f-src">A week after applying is usual. Change it if they gave you a date.</p>
        </div>
        <fieldset className="oc-block oc-result" disabled={archived}>
          <legend className="f-q">What happened</legend>
          <div className="oc-opts">
            {RESULTS.map((r) => (
              <label key={r} className={`oc-opt${result === r ? " is-on" : ""}`}>
                <input type="radio" name={name} checked={result === r} onChange={() => dispatch({ type: "apply/result", id: app.id, result: r })} />
                {RESULT_LABEL[r]}
              </label>
            ))}
          </div>
          <p className="f-src">Only you set this.</p>
        </fieldset>
      </div>

      <div className="oc-mail">
        <div className="oc-mail-head">
          <div>
            <h3>Watch Gmail for replies</h3>
            <p>Reads only mail from companies you applied to.</p>
            <p>You confirm every change. It never sends, replies or deletes.</p>
          </div>
          <button className={`s${watch ? "" : " s-main"}`} role="switch" aria-checked={watch} onClick={() => dispatch({ type: "account/patch", patch: { watchMail: !watch } })}>
            {watch ? "Turn off" : "Turn on"}
          </button>
        </div>
        {watch && (
          <>
            <div className="replies" aria-live="polite">
              {replies.map((r) => (
                <div className="reply" data-k={r.kind} key={r.id ?? r.label}>
                  <span className="r-kind">{r.label}</span>
                  <p className="r-sum">{r.sum}</p>
                  <p className="r-from">
                    {r.from}, {r.day}
                  </p>
                  <a className="s" href={gmailLink(r)} target="_blank" rel="noopener noreferrer">
                    <Icon name="open" />
                    Open in Gmail
                  </a>
                  {r.suggest && !r.handled && r.id && app.status !== "archived" && (
                    <div className="r-sugg">
                      <span>
                        Looks like: <b>{RESULT_LABEL[r.suggest]}</b>. Change your result?
                      </span>
                      <button className="s s-main" onClick={() => dispatch({ type: "apply/reply", id: app.id, replyId: r.id!, accept: true })}>
                        Set to {RESULT_LABEL[r.suggest]}
                      </button>
                      <button className="s" onClick={() => dispatch({ type: "apply/reply", id: app.id, replyId: r.id!, accept: false })}>
                        Dismiss
                      </button>
                    </div>
                  )}
                  {r.suggest && r.handled && <p className="r-done">{r.handled === "set" ? `You set the result to ${RESULT_LABEL[r.suggest]}.` : "You dismissed this suggestion."}</p>}
                </div>
              ))}
            </div>
            <p className="f-note">Sample emails in this mockup.</p>
            {more && app.status !== "archived" && (
              <p className="mock">
                <button onClick={() => dispatch({ type: "apply/demoReply", id: app.id })}>Demo: another reply arrives</button>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
