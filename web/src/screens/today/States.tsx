// The sheet when no job is open: the morning run on its way, the end of the pile, or why the search didn't run.
// All three sit on the wallpaper (.state), with their buttons in the dock.
import { useEffect, useRef } from "react";
import { ME, REFILL } from "../../data/credits";
import { NEXT_RUN } from "../../data/today";
import type { RunBlock, Task } from "../../model/types";
import { startMorningRun } from "../../shell/commands";
import { useApp } from "../../store";
import { blockReason } from "../../store/slices/credits";
import { jobOf } from "../../store/slices/jobs";
import { laterIds, verdictCount } from "../../store/slices/today";
import { progressOf } from "../../store/slices/work";
import { Icon } from "../../ui/Icon";
import { NoCvLink } from "./NoCvLink";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The run's line and bar on the wait screen. Only for the first run and a run started by hand: a run that finished
// before you woke shows as "Last run 7:04, 6 jobs" in the list instead (decision 17).
function RunLive({ run }: { run: Task | null }) {
  const { state } = useApp();
  const h = state.today.handoff;
  const bar = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const job = h?.first ? jobOf(state.jobs, h.jobId) : null;
  const waiting = run && run.status !== "running";
  const step = run && run.progress.step >= 0 ? run.steps[run.progress.step] : null;
  const text = job ? `First job found: ${job.main} at ${job.company}` : waiting ? run.why || "Waiting its turn" : step ? step.t : "Starting";
  const count = !job && step?.of ? `${run!.progress.count} of ${step.of}` : "";

  useEffect(() => {
    let frame = 0;
    const draw = (now: number) => {
      const p = run ? progressOf(run, now) : 1;
      if (bar.current) {
        bar.current.style.transform = `scaleX(${p.toFixed(4)})`;
      }
      const pct = String(Math.round(p * 100));
      if (track.current && track.current.getAttribute("aria-valuenow") !== pct) {
        track.current.setAttribute("aria-valuenow", pct);
      }
      if (run && run.status === "running" && p < 1) {
        frame = requestAnimationFrame(draw);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [run]);

  return (
    <div className={job ? "run-live is-found" : "run-live"}>
      <div className="run-text">
        <span role="status" data-runline="" key={job ? "found" : "run"}>
          {text}
        </span>{" "}
        <span className="run-n" aria-hidden="true">
          {count}
        </span>
      </div>
      <div className="run-track" role="progressbar" aria-label="Morning run" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} ref={track}>
        <i ref={bar} />
      </div>
    </div>
  );
}

export function WaitScreen() {
  const { state } = useApp();
  const run = state.work.tasks.find((t) => t.kind === "run" && t.status !== "done" && t.status !== "cancelled") ?? null;
  return (
    <div className="state">
      <h2 className="jt">The morning run is out.</h2>
      <p>Jobs land in the list as they're picked. You don't need to wait.</p>
      {(run || state.today.handoff) && <RunLive run={run} />}
    </div>
  );
}

export function DoneScreen() {
  const { state } = useApp();
  const t = state.today;
  return (
    <div className="state">
      <h2 className="jt">That's today's jobs.</h2>
      <p>
        {verdictCount(t, "yes")} yes, {verdictCount(t, "no")} no, {verdictCount(t, "later")} for later. Next run at {NEXT_RUN}.
      </p>
      <NoCvLink className="state-link" />
    </div>
  );
}

export function DoneBar() {
  const { state, dispatch } = useApp();
  const later = laterIds(state.today).length;
  return (
    <div className="bar">
      <span className="q">What next?</span>
      <div className="acts">
        {later > 0 && (
          <button className="b b-plain" data-act="again" onClick={() => dispatch({ type: "today/again" })}>
            <Icon name="skip" />
            Go through {plural(later, "later one")}
          </button>
        )}
        <button className="b b-yes" data-act="see-saved" onClick={() => dispatch({ type: "nav/view", view: "saved" })}>
          <Icon name="doc" />
          Go to Apply
        </button>
      </div>
    </div>
  );
}

// What the paused screen says, refreshed from the settings (the mockup's refreshRunBlock).
export function shownBlock(state: ReturnType<typeof useApp>["state"]): RunBlock {
  if (!state.today.runBlocked) {
    return "";
  }
  return (state.credits.morning ? blockReason(state.credits, "search") : "off") || "ready";
}

const BLOCKED: Record<Exclude<RunBlock, "">, [string, (cost: string) => string]> = {
  ready: ["Today's search hasn't run yet.", (cost) => `Run it now for ${cost}.`],
  short: ["You're out of credits, so today's search didn't run.", () => `Credits refill on ${REFILL}. Sorting jobs you already have stays free.`],
  off: ["Morning search is off.", () => "No credits are being used. Turn it on when you want new jobs."],
  paused: ["Your account is paused.", () => "Ask whoever runs jobbird about it."],
  stopped: ["jobbird has paused paid work for now.", () => "Sorting jobs you already have still works."],
};

const credits = (n: number) => `${n} ${n === 1 ? "credit" : "credits"}`;

export function PausedScreen() {
  const { state } = useApp();
  const why = shownBlock(state) || "ready";
  const [title, more] = BLOCKED[why];
  return (
    <div className="state">
      <h2 className="jt">{title}</h2>
      <p>{more(credits(state.credits.rules.search))}</p>
    </div>
  );
}

export function PausedBar() {
  const { state, dispatch } = useApp();
  const why = shownBlock(state) || "ready";
  const asked = state.credits.requests.some((r) => r.user === ME);
  if (why === "short") {
    return (
      <div className="bar">
        <span className="q">{asked ? "You asked for more. They'll show up in Credits once approved." : "Need them sooner?"}</span>
        {!asked && (
          <div className="acts">
            <button className="b b-yes" onClick={() => dispatch({ type: "credits/ask" })}>
              Ask for more credits
            </button>
          </div>
        )}
      </div>
    );
  }
  if (why === "off") {
    return (
      <div className="bar">
        <div className="acts">
          <button className="b b-yes" onClick={() => dispatch({ type: "credits/morning", on: true })}>
            Turn on morning search
          </button>
        </div>
      </div>
    );
  }
  if (why === "ready") {
    return (
      <div className="bar">
        <div className="acts">
          <button className="b b-yes" onClick={() => startMorningRun(state, dispatch)}>
            Run today's search
          </button>
        </div>
      </div>
    );
  }
  return null;
}
