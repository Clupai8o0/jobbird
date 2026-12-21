// The Browser tab: the company's own form drawn inside a browser frame, with a strip saying who's in control.
// HARD RULE: jobbird never presses Submit and never does a captcha. The page's Submit and the captcha only answer a
// person's own press (event.isTrusted); no code path calls them, and there is no submit in the backend.
import type { MouseEvent } from "react";
import { formAddress } from "../../data/apply";
import type { Application, JobView } from "../../model/types";
import { useApp } from "../../store";
import { stageOf } from "../../store/slices/apply";
import { Icon } from "../../ui/Icon";
import { carryOn, filledCount, isPaused, pause, takeOver, taskFor } from "./actions";
import { fmtDay } from "./parts";

export function BrowserTab({ app, job }: { app: Application; job: JobView }) {
  const { state, dispatch } = useApp();
  const st = stageOf(app);
  const task = taskFor(state, app);
  const archived = app.status === "archived";

  if (st !== "filling" && st !== "your-turn" && st !== "applied") {
    const unlock =
      st === "ready-to-fill"
        ? "Unlocks now: when the answers are right, start the fill from the bar below."
        : app.answers.length
          ? "Unlocks once every answer is filled in."
          : "Unlocks once jobbird has drafted your answers.";
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">The form opens here.</h2>
          <p>Once your answers are right, jobbird fills the form in this browser while you watch. Then you check it, do any captcha, and press Submit yourself.</p>
          <p className="ap-unlock">{unlock}</p>
        </div>
      </div>
    );
  }

  const filling = st === "filling";
  const paused = isPaused(task);
  const fields = app.answers.filter((f) => f.k !== "cv");
  const typed = filling ? filledCount(task, fields.length) : fields.length;
  const attached = filling ? Boolean(task && task.progress.step >= 2) : Boolean(app.pageCv);
  const cvFile = app.answers.find((f) => f.k === "cv")?.value ?? "";
  // "Received" only once the owner has said it went through; a press alone may not have worked.
  const done = st === "applied";
  const sentOnly = !done && Boolean(app.sent);
  const running = filling && task?.status === "running";

  // After a take over, the page keeps what jobbird had typed. An answer changed while it was paused isn't on the page.
  const behind = st === "your-turn" && app.tookOver ? fields.filter((f) => (app.page?.[f.k] ?? "") !== "" && app.page?.[f.k] !== f.value) : [];

  const pill: [string, string] = filling ? ["jobbird", paused ? "Paused" : "jobbird is filling"] : st === "applied" ? ["done", "Applied"] : app.sent ? ["done", "Sent"] : ["you", "Your turn"];

  // Only a person's own click counts. A scripted click is refused.
  const onSubmit = (e: MouseEvent<HTMLButtonElement>) => {
    if (!e.nativeEvent.isTrusted || filling || app.captcha) {
      e.preventDefault();
      return;
    }
    dispatch({ type: "apply/pressed", id: app.id });
  };
  const onCaptcha = (e: MouseEvent<HTMLInputElement>) => {
    if (!e.nativeEvent.isTrusted) {
      e.preventDefault();
      return;
    }
    dispatch({ type: "apply/captcha", id: app.id, done: e.currentTarget.checked });
  };

  return (
    <div className="bw-wrap">
      <div className="bw-ctl" data-who={filling ? "jobbird" : "you"} role="status" aria-live="polite">
        <span className="bw-ctl-dot" aria-hidden="true" />
        <span className="bw-ctl-t">
          {filling
            ? paused
              ? "Paused. jobbird types nothing until you carry on."
              : task?.status === "queued"
                ? "jobbird starts filling in a moment."
                : "jobbird is filling. Watch, or take over any time."
            : st === "applied"
              ? `Applied on ${fmtDay(app.appliedAt)}. You confirmed it.`
              : app.sent
                ? "You pressed Submit. Say below whether it went through."
                : app.captcha
                  ? "You're in control. The check on the page is yours to do."
                  : "You're in control. jobbird has stopped typing."}
          {behind.length > 0 && ` Not on the page yet: your new ${behind.map((f) => f.q.replace(/\?$/, "")).join(", ")}. Type it in yourself.`}
        </span>
        {filling && !archived && (
          <span className="bw-ctl-acts">
            {task && running && (
              <button className="s" onClick={() => pause(dispatch, task)}>
                Pause
              </button>
            )}
            {task && paused && (
              <button className="s s-main" onClick={() => carryOn(dispatch, task)}>
                Carry on
              </button>
            )}
            <button className="s" onClick={() => takeOver(dispatch, app, task)}>
              Take over
            </button>
          </span>
        )}
      </div>
      <div className="bw" role="group" aria-label={`${job.company}'s application form`}>
        <div className="bw-bar">
          <div className="bw-url">
            <Icon name="lock" />
            <span>{formAddress(job)}</span>
          </div>
          <span className="bw-st" data-s={pill[0]}>
            {pill[1]}
          </span>
        </div>
        <div className="site">
          {done ? (
            <div className="site-done">
              <h3>Application received</h3>
              <p className="site-co">Thanks. {job.company} will be in touch by email.</p>
            </div>
          ) : sentOnly ? (
            <div className="site-done">
              <h3>You pressed Submit</h3>
              <p className="site-co">Check what {job.company}'s page showed, then say below whether it went through.</p>
            </div>
          ) : (
            <>
              <h3>{job.title}</h3>
              <p className="site-co">{job.company}</p>
              {fields.map((f, i) => {
                // While paused the page keeps what jobbird typed; a changed answer is typed when it carries on.
                const value = filling ? (i < typed ? (app.page?.[f.k] ?? f.value) : "") : (app.page?.[f.k] ?? "");
                return (
                  <label key={f.k}>
                    {f.q}
                    <input
                      className={`site-in${filling && running && i === typed - 1 && task?.progress.step === 1 ? " is-now" : ""}`}
                      value={value}
                      readOnly={filling || archived}
                      onChange={(e) => dispatch({ type: "apply/pageType", id: app.id, k: f.k, value: e.target.value })}
                    />
                  </label>
                );
              })}
              <span className="site-lb">CV</span>
              <div className="site-file">
                {attached ? (
                  cvFile
                ) : !filling && !archived ? (
                  <button className="site-attach" onClick={() => dispatch({ type: "apply/pageCv", id: app.id })}>
                    Attach {cvFile}
                  </button>
                ) : (
                  "No file yet"
                )}
              </div>
              {!filling && app.captcha && (
                <label className="site-cap">
                  <input type="checkbox" onClick={onCaptcha} disabled={archived} />
                  I'm not a robot
                </label>
              )}
              <button type="button" className="site-submit" onClick={onSubmit} disabled={filling || app.captcha || !attached || archived}>
                Submit application
              </button>
            </>
          )}
        </div>
      </div>
      <p className="bw-note">Sample page. In the real app this is {job.company}'s live form. jobbird never presses Submit and never does a captcha.</p>
    </div>
  );
}
