// The "stop showing consulting firms?" question, worded once for Today and Learned. It only exists when the owner's
// own No answers back it (decision 14), and its evidence is those answers.
import { useCallback } from "react";
import { useApp } from "../../store";
import { jobOf } from "../../store/slices/jobs";
import { evidenceFor, groupOf, type Evidence } from "../../store/slices/learned";
import type { RootState } from "../../store/types";

export const names = (root: Pick<RootState, "jobs">, ids: string[]) => {
  const list = [...new Set(ids.map((id) => jobOf(root.jobs, id)?.company).filter((c): c is string => Boolean(c)))];
  return list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
};

export const evidenceLine = (root: Pick<RootState, "jobs">, ev: Evidence) => `You said no to ${ev.no} of ${ev.of}: ${names(root, ev.noIds)}.`;

export function useQuestion() {
  const { state, dispatch } = useApp();
  const l = state.learned;
  const g = l.question ? groupOf(l.asking) : undefined;
  const answer = useCallback(
    (stop: boolean) => {
      if (!g) {
        return;
      }
      dispatch({ type: "learned/answerQuestion", stop, at: new Date().toISOString() });
    },
    [g, dispatch],
  );
  if (!g) {
    return null;
  }
  const ev = evidenceFor(state, g);
  return { group: g, ev, title: `Stop showing ${g.plural}?`, line: evidenceLine(state, ev), answer };
}
