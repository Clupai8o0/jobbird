// "2 saved jobs without a CV": a quiet way to Apply. Making a CV costs credits, so the button for it lives in
// Apply, not beside Yes and No (decision 9).
import { useApp } from "../../store";
import { activeApps } from "../../store/slices/apply";

export function noCvCount(state: ReturnType<typeof useApp>["state"]) {
  return activeApps(state.apply).filter((a) => a.status === "no-cv" || a.status === "cv-stopped").length;
}

export function NoCvLink({ className }: { className: string }) {
  const { state, dispatch } = useApp();
  const n = noCvCount(state);
  if (!n) {
    return null;
  }
  return (
    <button type="button" className={className} onClick={() => dispatch({ type: "nav/view", view: "saved" })}>
      {n} saved {n === 1 ? "job" : "jobs"} without a CV
    </button>
  );
}
