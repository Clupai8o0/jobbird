// Multi-slice steps the shell and several screens share. Screens import these; only the shell edits this file.
import { PLANS } from "../data/plans";
import type { Dispatch } from "react";
import { blockReason } from "../store/slices/credits";
import type { AppAction, RootState } from "../store/types";

// The morning run (the mockup's startRun): refused with a reason when credits or settings say no, else charged and queued.
export function startMorningRun(state: RootState, dispatch: Dispatch<AppAction>) {
  const why = state.credits.morning ? blockReason(state.credits, "search") : "off";
  dispatch({ type: "today/runBlocked", why });
  if (why) {
    return;
  }
  dispatch({ type: "credits/spend", action: "search", label: "Morning job search" });
  dispatch({ type: "work/enqueue", kind: "run", plan: PLANS.run(state.today.picks.length), paid: true });
}

// Full screen on and off (the mockup's "fullwin").
export function toggleFullScreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}
