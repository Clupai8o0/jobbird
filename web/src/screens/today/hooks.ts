// Today's background behaviour: when to start learning, the first job's hand-off from the wait screen, the
// first-job hint, and the demo's replay. Each runs from the Today sheet only.
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SCORED_COUNT } from "../../data/jobs";
import { PLANS } from "../../data/plans";
import { startMorningRun } from "../../shell/commands";
import { rootReducer, useApp } from "../../store";
import type { AppAction } from "../../store/types";
import { allArrived, openCount, unlearned } from "../../store/slices/today";
import { nextTaskId } from "../../store/slices/work";

export const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// A view transition for a change of screen, as the mockup's morph(). Falls back to a plain change.
export function morph(kind: string, change: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  const root = document.documentElement;
  if (calm() || !doc.startViewTransition || root.dataset.vt) {
    change();
    return;
  }
  root.dataset.vt = kind;
  const done = () => {
    delete root.dataset.vt;
  };
  const t = doc.startViewTransition(() => flushSync(change));
  t.ready.catch(() => {});
  t.finished.then(done, done);
}

// Learning runs after 5 new yes/no answers, or when no job is left to answer (a7 1845). It's free.
// New answers join a learning task that hasn't finished yet instead of starting another.
export function useLearning() {
  const { state, dispatch } = useApp();
  const t = state.today;
  const fresh = unlearned(t);
  const out = allArrived(t) && !openCount(t);
  const key = `${fresh.join()}|${out}`;
  const handled = useRef("");
  useEffect(() => {
    // Remember every key seen, not only the last one acted on: after a cancelled learning task the same answers come
    // back with the same key, and they must start a new task.
    if (handled.current === key) {
      return;
    }
    handled.current = key;
    if (!fresh.length || (fresh.length < 5 && !out)) {
      return;
    }
    const current = state.work.tasks.find((x) => x.kind === "learn" && (x.status === "queued" || x.status === "running"));
    if (current) {
      const n = Object.values(t.taught).filter((id) => id === current.id).length + fresh.length;
      dispatch({ type: "today/taught", jobIds: fresh, task: current.id });
      dispatch({ type: "work/stepText", id: current.id, step: 0, t: `Reading your ${n} answers` });
      return;
    }
    const id = nextTaskId(state);
    dispatch({ type: "work/enqueue", kind: "learn", plan: PLANS.learn(fresh.length, SCORED_COUNT - t.picks.length) });
    dispatch({ type: "today/taught", jobIds: fresh, task: id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

// The first job shows on the wait screen for a moment, then its sheet rises. A later job only rises (a7 1572).
export function useHandoff() {
  const { state, dispatch } = useApp();
  const h = state.today.handoff;
  const view = state.nav.view;
  useEffect(() => {
    if (!h) {
      return;
    }
    const open = () => dispatch({ type: "today/openHandoff" });
    const timer = setTimeout(
      () => {
        if (view !== "today" || document.hidden) {
          open();
        } else {
          morph("sheet", open);
        }
      },
      h.first && !calm() ? 760 : 0,
    );
    return () => clearTimeout(timer);
  }, [h, view, dispatch]);
}

// A brand-new person's first job: the Yes and No buttons ring once (a7 firstJobNudge).
export function useNudge(): boolean {
  const { state, dispatch } = useApp();
  const t = state.today;
  const [on, setOn] = useState(false);
  const due = !t.nudged && state.auth.fresh && !state.auth.preview && state.nav.view === "today" && t.sel !== null && t.decisions.length === 0;
  useEffect(() => {
    if (!due) {
      return;
    }
    dispatch({ type: "today/nudged" });
    setOn(true);
  }, [due, dispatch]);
  useEffect(() => {
    if (!on) {
      return;
    }
    const timer = setTimeout(() => setOn(false), 2600);
    return () => clearTimeout(timer);
  }, [on]);
  return on && t.decisions.length === 0;
}

// The demo's replay starts a fresh morning run.
export function useReplay() {
  const { state, dispatch } = useApp();
  const replay = state.today.replay;
  useEffect(() => {
    if (!replay) {
      return;
    }
    // The new run is judged on the state after the old run is cancelled and refunded, so the last credit can pay for it.
    const before: AppAction[] = [
      { type: "today/replayed" },
      ...state.work.tasks.filter((x) => x.kind === "run" && (x.status === "queued" || x.status === "running")).map((x) => ({ type: "work/cancel" as const, id: x.id })),
    ];
    before.forEach((a) => dispatch(a));
    startMorningRun(before.reduce(rootReducer, state), dispatch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);
}
