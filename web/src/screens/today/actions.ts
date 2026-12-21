// Today's actions that touch more than its own slice: answering (with the ask-first rule for a yes that has work),
// undo, and the background tasks a changed answer makes stale. Screens call these; reducers do the rest.
import { useCallback, type Dispatch } from "react";
import type { Backend } from "../../backend";
import { useBackend } from "../../backend";
import type { Application, JobId, VerdictKind } from "../../model/types";
import { useApp } from "../../store";
import { appForJob } from "../../store/slices/apply";
import { tasksStoppedBy } from "../../store/slices/archive";
import { decisionOf, lastOp } from "../../store/slices/today";
import type { AppAction, RootState } from "../../store/types";

// Paid work a yes has led to, which changing the answer would archive (decision 4). Never deleted, only archived.
export function workOf(app: Application | null): { cv: boolean; answers: boolean; busy: boolean } | null {
  if (!app || app.status === "archived") {
    return null;
  }
  const cv = app.cv !== null;
  const answers = app.answers.length > 0;
  const busy = ["drafting-cv", "drafting-answers", "filling"].includes(app.status);
  return cv || answers || busy ? { cv, answers, busy } : null;
}

// The learning task still reading this job's answer, which a changed answer makes stale.
export function liveLearn(state: RootState, jobId: JobId): number | null {
  const task = state.today.taught[jobId];
  if (task === undefined) {
    return null;
  }
  const t = state.work.tasks.find((x) => x.id === task);
  return t && (t.status === "queued" || t.status === "running") ? t.id : null;
}

export function useTodayActions() {
  const { state, dispatch } = useApp();
  const backend = useBackend();

  const answer = useCallback(
    (jobId: JobId, verdict: VerdictKind, asked = false) => {
      const prev = decisionOf(state.today, jobId);
      if (!asked && prev?.verdict === "yes" && verdict !== "yes" && workOf(appForJob(state.apply, jobId))) {
        dispatch({ type: "today/confirm", jobId, verdict });
        return;
      }
      const stale = prev && prev.verdict !== verdict ? liveLearn(state, jobId) : null;
      if (state.nav.flash) {
        dispatch({ type: "nav/flash", text: "" });
      }
      const action = { type: "today/answer", jobId, verdict, at: new Date().toISOString() } as const;
      // Archiving stops the application's unfinished work; the slices cancel and refund it, the server is told here.
      const stopped = tasksStoppedBy(state, action);
      dispatch(action);
      stopped.forEach((t) => void backend.cancelTask(t.id));
      if (stale !== null) {
        dispatch({ type: "work/cancel", id: stale });
        void backend.cancelTask(stale);
      }
      void backend.decide(jobId, verdict, verdict === "no" && prev ? prev.reasons : [], prev?.note ?? "");
    },
    [state, dispatch, backend],
  );

  const undo = useCallback(() => {
    const op = lastOp(state.today);
    if (!op) {
      return;
    }
    const stale = op.nav ? null : liveLearn(state, op.jobId);
    if (state.nav.flash) {
      dispatch({ type: "nav/flash", text: "" });
    }
    const stopped = tasksStoppedBy(state, { type: "today/undo" });
    dispatch({ type: "today/undo" });
    stopped.forEach((t) => void backend.cancelTask(t.id));
    if (stale !== null) {
      dispatch({ type: "work/cancel", id: stale });
      void backend.cancelTask(stale);
    }
    if (!op.nav) {
      void backend.undoDecision(op.jobId);
    }
  }, [state, dispatch, backend]);

  return { answer, undo };
}

// "Restore to Apply" on an archived application: its job is a yes again (no undo step in Today), and a learning
// task still reading the old no is stopped, as when the answer is changed in Today.
export function restoreToApply(state: RootState, dispatch: Dispatch<AppAction>, backend: Backend, app: Application) {
  const stale = liveLearn(state, app.jobId);
  dispatch({ type: "apply/restore", id: app.id, jobId: app.jobId, at: new Date().toISOString() });
  if (stale !== null) {
    dispatch({ type: "work/cancel", id: stale });
    void backend.cancelTask(stale);
  }
}
