import { useEffect, useRef } from "react";
import { useApp } from "../store";
import { headTask } from "../store/slices/work";

// Plays out the task queue (mock only; the server does this for real): the head task runs through its steps on the
// mockup's timings, dispatching work/start, work/progress (only when the step or its count changes), work/finish,
// then work/remove a second later. Cancelled tasks are removed straight away. Slices react to those actions.
export function useTaskRunner() {
  const { state, dispatch } = useApp();
  const head = headTask(state.work);
  const latest = useRef(head);
  latest.current = head;

  // Done and cancelled cards leave the menu.
  const gone = state.work.tasks.filter((t) => t.status === "done" || t.status === "cancelled").map((t) => `${t.id}:${t.status}`).join();
  useEffect(() => {
    if (!gone) {
      return;
    }
    const timers = gone.split(",").map((key) => {
      const [id, status] = key.split(":");
      return setTimeout(() => dispatch({ type: "work/remove", id: +id }), status === "done" ? 1000 : 0);
    });
    return () => timers.forEach(clearTimeout);
  }, [gone, dispatch]);

  const id = head?.id ?? null;
  const startedAt = head?.startedAt ?? null;

  useEffect(() => {
    const t = latest.current;
    if (id === null || !t) {
      return;
    }
    if (startedAt === null) {
      dispatch({ type: "work/start", id, at: performance.now() });
      return;
    }
    const steps = t.steps;
    const total = steps.reduce((sum, s) => sum + s.ms, 0);
    let lastStep = t.progress.step;
    let lastCount = t.progress.count;
    // A timer, not requestAnimationFrame: frames stop in a background tab (and come rarely in headless Chrome),
    // which froze the run on its first step. The cards animate themselves; this only moves the counts on.
    const tick = () => {
      const now = performance.now();
      let left = now - startedAt;
      let i = 0;
      while (i < steps.length - 1 && left >= steps[i].ms) {
        left -= steps[i].ms;
        i += 1;
      }
      // A background tab can jump several steps at once, so finish every step crossed.
      for (let k = Math.max(lastStep, 0); k < i; k += 1) {
        if (steps[k].of && !(k === lastStep && lastCount === steps[k].of)) {
          dispatch({ type: "work/progress", id, step: k, count: steps[k].of! });
        }
      }
      const s = steps[i];
      const count = s.of ? Math.ceil(Math.min(1, left / s.ms) * s.of) : 0;
      if (i !== lastStep || count !== lastCount) {
        dispatch({ type: "work/progress", id, step: i, count });
        lastStep = i;
        lastCount = count;
      }
      if (now - startedAt >= total) {
        clearInterval(timer);
        dispatch({ type: "work/finish", id });
      }
    };
    const timer = setInterval(tick, 50);
    tick();
    return () => clearInterval(timer);
  }, [id, startedAt, dispatch]);
}
