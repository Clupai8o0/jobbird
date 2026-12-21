// Apply: saved jobs and the workspace for each (Ad, CV, Answers, Browser, Outcome), plus the next-step bar.
// HARD RULES: jobbird never submits; the owner presses Submit on the company's page and then confirms it went through.
// CV lines and answers come only from the CV and the owner's facts. Sample content is labelled as sample.
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { RESULT_LABEL } from "../../data/apply";
import type { Application, ApplyTab, JobView } from "../../model/types";
import { useApp } from "../../store";
import { activeApps, archivedApps, hasAnswers, hasCv, selectedApp, stageOf, unanswered } from "../../store/slices/apply";
import { jobOf } from "../../store/slices/jobs";
import { openPeople } from "../../store/slices/people";
import { useBodyData } from "../../shell/useBodyData";
import { useScreenKeys } from "../../shell/keys";
import { useRails } from "../../shell/useRails";
import { Icon } from "../../ui/Icon";
import { Logo } from "../../ui/Logo";
import { isPaused, makeCv, taskFor } from "./actions";
import { useBackend } from "../../backend";
import { AdTab } from "./AdTab";
import { AnswersTab } from "./AnswersTab";
import { BrowserTab } from "./BrowserTab";
import { CvTab } from "./CvTab";
import { NextStep } from "./NextStep";
import { OutcomeTab } from "./OutcomeTab";
import type { Task } from "../../model/types";
import "./apply.css";

const TABS: [ApplyTab, string][] = [
  ["job", "Ad"],
  ["cv", "CV"],
  ["form", "Answers"],
  ["browser", "Browser"],
  ["replies", "Outcome"],
];

// The one-line state under each row, and the row class the mockup's CSS colours by (cv-done, cv-failed...).
function rowState(app: Application, task: Task | null): [string, string] {
  const st = stageOf(app);
  const queued = task?.status === "queued";
  if (app.status === "archived") {
    return ["Archived", "none"];
  }
  if (app.confirming) {
    return ["Did it go through?", "done"];
  }
  switch (st) {
    case "applied": {
      if (app.replies.some((r) => r.suggest && !r.handled)) {
        return ["An email to check", "done"];
      }
      const r = app.result ?? "waiting";
      return [r === "waiting" ? "Applied" : r === "no" ? "Not this time" : RESULT_LABEL[r], "done"];
    }
    case "your-turn":
      return [app.captcha ? "A check needs you" : "Filled, your turn", "done"];
    case "filling":
      return [isPaused(task) ? "Filling paused" : queued ? "Filling soon" : "Filling the form", "making"];
    case "ready-to-fill":
      return ["Check your answers", "done"];
    case "needs-you": {
      const n = unanswered(app).length;
      return [n === 1 ? "A question for you" : `${n} questions for you`, "done"];
    }
    case "drafting-answers":
      return [queued ? "Preparing soon" : "Preparing answers", "making"];
    case "cv-ready":
      return [app.ownCv ? "Your own CV" : "CV ready", "done"];
    case "drafting-cv":
      return [queued ? "CV waiting" : "Making CV", "making"];
    case "cv-stopped":
      return ["CV stopped", "failed"];
    default:
      return [app.ownCv ? "Your own CV" : "No CV yet", app.ownCv ? "done" : "none"];
  }
}

export function ListHead() {
  const { state } = useApp();
  const n = activeApps(state.apply).length;
  return (
    <>
      <h2>Apply</h2>
      <span>
        {n} {n === 1 ? "job" : "jobs"}
      </span>
    </>
  );
}

function Row({ app, job }: { app: Application; job: JobView }) {
  const { state, dispatch } = useApp();
  const [label, cls] = rowState(app, taskFor(state, app));
  const sel = state.apply.sel === app.id;
  const listMin = useRails().listMin;
  return (
    <button
      className={`row cv-${cls}${sel ? " is-sel" : ""}${app.status === "archived" ? " ap-archived" : ""}`}
      title={listMin ? `${job.main}, ${job.company}` : undefined}
      aria-current={sel ? "true" : undefined}
      onClick={() => dispatch({ type: "apply/select", id: app.id })}
    >
      <span className="st">
        <Icon name="doc" />
      </span>
      <Logo name={job.company} src={job.logo} />
      <span className="tx">
        <b>{job.main}</b>
        <small>{job.company}</small>
        <em>{label}</em>
      </span>
      <span className="sc" />
    </button>
  );
}

export function List() {
  const { state } = useApp();
  const withJob = (list: Application[]) => list.map((app) => ({ app, job: jobOf(state.jobs, app.jobId) })).filter((x): x is { app: Application; job: JobView } => x.job !== null);
  const active = withJob(activeApps(state.apply));
  const archived = withJob(archivedApps(state.apply));
  return (
    <div className="rows-in" data-list="saved">
      {!active.length && <p className="ap-listempty">Jobs you say yes to land here.</p>}
      {active.map(({ app, job }) => (
        <Row key={app.id} app={app} job={job} />
      ))}
      {archived.length > 0 && (
        <>
          <p className="ap-group" id="ap-archived">
            Archived
          </p>
          <div role="group" aria-labelledby="ap-archived" className="ap-group-rows">
            {archived.map(({ app, job }) => (
              <Row key={app.id} app={app} job={job} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function tabDone(app: Application, tab: ApplyTab): boolean {
  const st = stageOf(app);
  switch (tab) {
    case "cv":
      return hasCv(app);
    case "form":
      return hasAnswers(app) && st !== "needs-you";
    case "browser":
      return st === "applied";
    case "replies":
      return st === "applied" && app.result !== undefined && app.result !== "waiting";
    default:
      return false;
  }
}

function Tabs({ app }: { app: Application }) {
  const { state, dispatch } = useApp();
  const now = state.apply.tab;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    e.preventDefault();
    const i = TABS.findIndex(([t]) => t === now);
    const j = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    const next = TABS[j][0];
    dispatch({ type: "apply/tab", tab: next });
    refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="This application" onKeyDown={onKey}>
      {TABS.map(([t, label], i) => {
        const done = tabDone(app, t);
        return (
          <button
            key={t}
            ref={(el) => {
              refs.current[t] = el;
            }}
            id={`ap-tab-${t}`}
            className={`tab${now === t ? " now" : ""}${done ? " is-done" : ""}`}
            role="tab"
            aria-selected={now === t}
            aria-controls="ap-panel"
            tabIndex={now === t ? 0 : -1}
            onClick={() => dispatch({ type: "apply/tab", tab: t })}
          >
            <Icon name="check" />
            <span className="tn">{i + 1}</span>
            {label}
          </button>
        );
      })}
    </div>
  );
}

function Panel({ app, job }: { app: Application; job: JobView }) {
  const { state } = useApp();
  switch (state.apply.tab) {
    case "cv":
      return <CvTab app={app} job={job} />;
    case "form":
      return <AnswersTab app={app} job={job} />;
    case "browser":
      return <BrowserTab app={app} job={job} />;
    case "replies":
      return <OutcomeTab app={app} job={job} />;
    default:
      return <AdTab job={job} appId={app.id} />;
  }
}

export function Sheet() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const app = selectedApp(state.apply);
  const job = jobOf(state.jobs, app?.jobId);
  const read = useRef<HTMLDivElement>(null);
  const tab = state.apply.tab;
  useBodyData({ noapply: app && job ? undefined : "1" });

  // A new job or tab starts at the top.
  useEffect(() => {
    if (read.current) {
      read.current.scrollTop = 0;
    }
  }, [app?.id, tab]);

  useScreenKeys((e, typing) => {
    if (typing || e.repeat) {
      return false;
    }
    const key = e.key.toLowerCase();
    const inRead = e.target instanceof Element && Boolean(e.target.closest(".read, [role=tablist]"));
    if (key === "j" || key === "k" || ((e.key === "ArrowDown" || e.key === "ArrowUp") && !inRead)) {
      e.preventDefault();
      dispatch({ type: "apply/move", step: key === "j" || e.key === "ArrowDown" ? 1 : -1 });
      return true;
    }
    if (!app || !job) {
      return false;
    }
    if (["1", "2", "3", "4", "5"].includes(key)) {
      dispatch({ type: "apply/tab", tab: TABS[+key - 1][0] });
      return true;
    }
    if (key === "o") {
      window.open(job.url, "_blank", "noopener,noreferrer");
      dispatch({ type: "apply/opened", id: app.id });
      return true;
    }
    if (key === "c" && app.status !== "archived" && !app.ownCv && (app.status === "no-cv" || app.status === "cv-stopped") && !taskFor(state, app)) {
      makeCv({ state, dispatch, backend }, app, job);
      return true;
    }
    return false;
  });

  if (!app || !job) {
    return (
      <div className="apply-empty">
        <div className="apply-empty-in">
          <h2 className="jt">No jobs to apply to yet</h2>
          <p className="g-sub">Say yes to a job in Today and it comes here, ready for a CV and an application.</p>
        </div>
        <div className="setup-dock">
          <div className="dock-in">
            <div className="bar">
              <div className="acts">
                <button className="b b-yes" onClick={() => dispatch({ type: "nav/view", view: "today" })}>
                  Go to Today
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const archived = app.status === "archived";
  const applied = stageOf(app) === "applied";
  return (
    <>
      <div className="panehead ap-head">
        <Tabs app={app} />
        <div className="ap-links">
          {!archived && !applied && !app.confirming && (
            <button className="ap-link ap-link-self" onClick={() => dispatch({ type: "apply/selfApplied", id: app.id })}>
              I applied myself
            </button>
          )}
          {!archived && (
            <button
              className="ap-link"
              onClick={() => openPeople(dispatch, job.company)}
            >
              <Icon name="people" />
              People at {job.company}
            </button>
          )}
        </div>
      </div>
      <div className={tab === "browser" ? "read ap-read-wide" : "read"} ref={read} tabIndex={0} id="ap-panel" role="tabpanel" aria-labelledby={`ap-tab-${tab}`}>
        {app.needsReview && !archived && (
          <div className="ap-review" role="status">
            <span>{app.needsReview}</span>
            <button
              className="s"
              onClick={() => {
                dispatch({ type: "account/tab", tab: "cv" });
                dispatch({ type: "nav/view", view: "account" });
              }}
            >
              Your facts
            </button>
            <button className="s s-main" onClick={() => dispatch({ type: "apply/reviewed", id: app.id })}>
              Checked
            </button>
          </div>
        )}
        {/* Keyed by application: an unsaved answer or chat line never carries over to another job. */}
        <Panel key={app.id} app={app} job={job} />
      </div>
      <div className="dock">
        <div className="dock-in">
          <NextStep app={app} job={job} />
        </div>
      </div>
    </>
  );
}
