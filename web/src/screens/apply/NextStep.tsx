// The next-step bar under the workspace (the mockup's dock): one primary action with its credit price, in the same
// place for every job. Disabled actions say why. People is never here (it's a side link in the header).
// Hard rule: no button here submits. "Yes, it went through" only records the owner's own word.
import type { ReactNode } from "react";
import { ME } from "../../data/credits";
import type { Application, JobView, WorkAction } from "../../model/types";
import { useBackend } from "../../backend";
import { useApp } from "../../store";
import { pendingProposals, stageOf, unanswered } from "../../store/slices/apply";
import { blockReason, leftFor } from "../../store/slices/credits";
import { headTask } from "../../store/slices/work";
import { Icon } from "../../ui/Icon";
import { carryOn, cr, fill, isPaused, makeCv, prepare, takeOver, taskFor } from "./actions";
import { Meter, fmtDay, stepText } from "./parts";
import { restoreToApply } from "../today/actions";

function Bar({ q, err, acts, live = true }: { q: ReactNode; err?: boolean; acts?: ReactNode; live?: boolean }) {
  return (
    <div className="bar bar-saved">
      <span className={`q${err ? " q-err" : ""}`} aria-live={live ? "polite" : undefined}>
        {q}
      </span>
      {acts && <div className="acts">{acts}</div>}
    </div>
  );
}

export function NextStep({ app, job }: { app: Application; job: JobView }) {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const ctx = { state, dispatch, backend };
  const tab = state.apply.tab;
  const co = job.company;
  const st = stageOf(app);
  const task = taskFor(state, app);
  const flash = state.apply.flash;
  const cost = (action: WorkAction) => <span className="cost">{cr(state.credits.rules[action])}</span>;
  const go = (t: typeof tab) => dispatch({ type: "apply/tab", tab: t });

  // Credits or the admin say no: the reason, and the one thing that helps.
  const blocked = (action: WorkAction, label: string) => {
    const why = blockReason(state.credits, action);
    if (why === "short") {
      const asked = state.credits.requests.some((r) => r.user === ME);
      return (
        <Bar
          q={`${label} needs ${cr(state.credits.rules[action])}. You have ${leftFor(state.credits, ME)}.`}
          acts={
            <button className="b b-yes" disabled={asked} onClick={() => dispatch({ type: "credits/ask" })}>
              {asked ? "Asked for more" : "Ask for more credits"}
            </button>
          }
        />
      );
    }
    if (why) {
      return <Bar q={why === "stopped" ? "jobbird has paused paid work for now." : "Your account is paused."} />;
    }
    return null;
  };

  if (app.status === "archived") {
    return (
      <Bar
        q="Archived: you changed your answer to No. The CV and answers are kept."
        acts={
          <button className="b b-yes" onClick={() => restoreToApply(state, dispatch, backend, app)}>
            <Icon name="undo" />
            Restore to Apply
          </button>
        }
      />
    );
  }

  if (app.confirming) {
    const yes = (label: string) => (
      <button
        className="b b-yes"
        onClick={() => {
          dispatch({ type: "apply/confirm", id: app.id, yes: true, at: new Date().toISOString() });
          void backend.confirmApplied(app.id);
        }}
      >
        <Icon name="check" />
        {label}
      </button>
    );
    const no = (label: string) => (
      <button className="b b-plain" onClick={() => dispatch({ type: "apply/confirm", id: app.id, yes: false, at: "" })}>
        {label}
      </button>
    );
    if (app.confirming === "self") {
      return <Bar q={`Applied to ${co} yourself? jobbird records today as the date.`} acts={<>{no("Cancel")}{yes("Yes, I applied")}</>} />;
    }
    if (app.confirming === "opened") {
      return (
        <Bar
          q="Pressed Submit in the other window? Did it go through?"
          acts={
            <>
              <button className="b b-plain" onClick={() => window.open(job.url, "_blank", "noopener,noreferrer")}>
                <Icon name="open" />
                Open the job again
              </button>
              {no("Not yet")}
              {yes("Yes, it went through")}
            </>
          }
        />
      );
    }
    return <Bar q="You pressed Submit. Did it go through?" acts={<>{no("Not yet")}{yes("Yes, it went through")}</>} />;
  }

  if (st === "applied") {
    if (tab === "replies") {
      return (
        <Bar
          q={`Applied on ${fmtDay(app.appliedAt)}. Follow up on ${fmtDay(app.followUp)}.`}
          acts={
            <button className="b b-plain" onClick={() => dispatch({ type: "apply/unapply", id: app.id })}>
              Not applied after all
            </button>
          }
        />
      );
    }
    return (
      <Bar
        q={`Applied on ${fmtDay(app.appliedAt)}.`}
        acts={
          <button className="b b-yes" onClick={() => go("replies")}>
            See the outcome
          </button>
        }
      />
    );
  }

  // Background work that stopped for a reason other than a pause.
  if (task && (task.status === "failed" || (task.status === "blocked" && !isPaused(task)))) {
    return (
      <Bar
        err
        q={`Stopped: ${task.why}`}
        acts={
          <button className="b b-yes" onClick={() => dispatch({ type: "work/resume", id: task.id })}>
            Try again
          </button>
        }
      />
    );
  }

  // Waiting in line or working.
  if (task && (st === "drafting-cv" || st === "drafting-answers" || st === "filling")) {
    if (isPaused(task)) {
      return (
        <Bar
          q="Paused. jobbird types nothing until you carry on."
          acts={
            tab === "browser" ? undefined : (
              <>
                <button className="b b-plain" onClick={() => takeOver(dispatch, app, task)}>
                  Take over
                </button>
                <button className="b b-yes" onClick={() => carryOn(dispatch, task)}>
                  Carry on
                </button>
              </>
            )
          }
        />
      );
    }
    const see =
      st === "filling" && tab !== "browser" ? (
        <button className="b b-yes" onClick={() => go("browser")}>
          Watch it fill
        </button>
      ) : undefined;
    if (task.status === "queued") {
      const head = headTask(state.work);
      return <Bar q={head && head.id !== task.id ? `Waiting for: ${head.title}` : "Starting soon."} acts={see} />;
    }
    return (
      <Bar
        live={false}
        q={
          <span className="making">
            <span>{stepText(task)}</span>
            <Meter task={task} />
          </span>
        }
        acts={see}
      />
    );
  }

  if (st === "no-cv" && !app.ownCv) {
    return (
      blocked("cv", "A tailored CV") ?? (
        <Bar
          q={flash || `Next, make a CV for ${co}.`}
          acts={
            <button className="b b-yes" onClick={() => makeCv(ctx, app, job)}>
              <Icon name="doc" />
              Make tailored CV <kbd>C</kbd>
              {cost("cv")}
            </button>
          }
        />
      )
    );
  }

  if (st === "cv-stopped") {
    return (
      blocked("cv", "Another try") ?? (
        <Bar
          err={tab !== "cv"}
          q={tab === "cv" ? "Want another try?" : "The truth check stopped this CV. Your credits came back."}
          acts={
            <button className="b b-yes" onClick={() => makeCv(ctx, app, job)}>
              <Icon name="doc" />
              Try again <kbd>C</kbd>
              {cost("cv")}
            </button>
          }
        />
      )
    );
  }

  if (st === "cv-ready" || (st === "no-cv" && app.ownCv)) {
    return (
      blocked("fill", "Preparing the application") ?? (
        <Bar
          q={`${app.ownCv ? "Using your own CV" : "CV ready"}. Next, prepare the application.`}
          acts={
            <button className="b b-yes" onClick={() => prepare(ctx, app, job)}>
              <Icon name="note" />
              Prepare application
              {cost("fill")}
            </button>
          }
        />
      )
    );
  }

  if (st === "needs-you") {
    const n = unanswered(app).length;
    if (tab === "form") {
      return <Bar q={`Answer the ${n === 1 ? "question" : `${n} questions`} jobbird doesn't know, above.`} />;
    }
    return (
      <Bar
        q={`jobbird has ${n === 1 ? "a question" : `${n} questions`} for you.`}
        acts={
          <button className="b b-yes" onClick={() => go("form")}>
            <Icon name="note" />
            Show {n === 1 ? "the question" : "the questions"}
          </button>
        }
      />
    );
  }

  if (st === "ready-to-fill") {
    const why = blockReason(state.credits, "fill", 0);
    if (why === "stopped" || why === "paused") {
      return blocked("fill", "") ?? <Bar q="Paid work is paused." />;
    }
    if (!state.account.account.helper) {
      return (
        <Bar
          q="To fill forms, jobbird needs its browser helper."
          acts={
            <button
              className="b b-yes"
              onClick={() => {
                dispatch({ type: "account/tab", tab: "search" });
                dispatch({ type: "nav/view", view: "account" });
              }}
            >
              Set up the helper
            </button>
          }
        />
      );
    }
    const props = pendingProposals(app).length;
    const editing = state.apply.editing !== null;
    const reason = props ? "Accept or dismiss jobbird's suggested change first." : editing ? "Save the answer you're changing first." : "";
    return (
      <Bar
        q={reason || flash || "Check the answers. Then jobbird fills the form while you watch."}
        acts={
          <button className="b b-yes" disabled={Boolean(reason)} onClick={() => fill(ctx, app, job)}>
            <Icon name="check" />
            Answers are right, fill the form
          </button>
        }
      />
    );
  }

  if (st === "your-turn") {
    const say = app.captcha ? "Your turn. Do the check on the page, then press Submit." : "Your turn. Check the page, then press Submit on it.";
    const pop = (
      <button
        className="b b-plain"
        onClick={() => {
          window.open(job.url, "_blank", "noopener,noreferrer");
          dispatch({ type: "apply/opened", id: app.id });
        }}
      >
        <Icon name="open" />
        Open the job on LinkedIn
      </button>
    );
    // Opening the job asks nothing. Only the owner's own "I submitted it there" asks whether it went through.
    const there = app.opened ? (
      <button className="b b-plain" onClick={() => dispatch({ type: "apply/submittedThere", id: app.id })}>
        I submitted it there
      </button>
    ) : null;
    if (tab === "browser") {
      return (
        <Bar
          q={say}
          acts={
            <>
              {pop}
              {there}
            </>
          }
        />
      );
    }
    return (
      <Bar
        q={say}
        acts={
          <>
            {pop}
            {there}
            <button className="b b-yes" onClick={() => go("browser")}>
              See the browser
            </button>
          </>
        }
      />
    );
  }

  return <Bar q="" />;
}
