// The top of the app: gate or app or admin, the body data-* the stylesheet reads, the address bar, global keys,
// and the task queue. Screens never need to touch any of this.
import { useEffect, useRef } from "react";
import { SignIn, Setup } from "../screens/gate";
import { useApp } from "../store";
import { hasList, navCounts, selectDetail } from "../store/selectors";
import { AdminFrame } from "./AdminFrame";
import { AppFrame } from "./AppFrame";
import { startMorningRun } from "./commands";
import { isTyping, useKeyRegistry } from "./keys";
import { hashFor, parseHash } from "./routes";
import { useTaskRunner } from "./useTaskRunner";
import { useBodyData } from "./useBodyData";
import { useRails, railsFor } from "./useRails";

const bit = (b: boolean) => (b ? "1" : "0");

export function Shell() {
  const { state } = useApp();
  const stage = state.auth.stage;
  const admin = state.nav.role === "admin";
  const counts = navCounts(state);
  const rails = useRails();

  useBodyData({
    auth: stage,
    role: state.nav.role,
    view: state.nav.view,
    detail: selectDetail(state),
    sidemin: bit(rails.sideMin),
    listmin: bit(rails.listMin),
    low: bit(counts.low),
    newlearn: bit(Boolean(counts.learnedNew)),
    idle: bit(state.work.tasks.length === 0),
    tab: state.apply.tab,
    demo: state.auth.demo ? "1" : undefined,
  });

  useTaskRunner();
  useAddressBar();
  useGlobalKeys();
  useMorningRun();

  if (stage === "signin") {
    return <SignIn />;
  }
  if (stage === "setup") {
    return <Setup />;
  }
  return admin ? <AdminFrame /> : <AppFrame />;
}

// Keep the hash in step with the view (so a reload comes back to it), and follow hand-typed hash changes.
// Preview links (#saved&low ...) are left as typed, so reloading one shows the same preview.
function useAddressBar() {
  const { state, dispatch } = useApp();
  const hash = hashFor(state);
  const preview = state.auth.preview;
  useEffect(() => {
    if (!preview && location.hash !== hash) {
      history.replaceState(null, "", hash);
    }
  }, [hash, preview]);
  useEffect(() => {
    const on = () => dispatch({ type: "nav/route", route: parseHash(location.hash) });
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, [dispatch]);
}

// One keydown listener for the whole app (a7 2363). The open screen's handler goes first; then [ and ] fold panes.
function useGlobalKeys() {
  const { state, dispatch } = useApp();
  const registry = useKeyRegistry();
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const s = latest.current;
      if (e.metaKey || e.ctrlKey || e.altKey || s.auth.stage !== "app" || e.defaultPrevented) {
        return;
      }
      if (s.nav.role === "admin") {
        if (e.key === "Escape" && s.layout.wmax) {
          dispatch({ type: "layout/maxWidget", widget: null });
        }
        return;
      }
      if (s.nav.view === "account") {
        return;
      }
      const typing = isTyping(e.target);
      if (registry.current?.(e, typing)) {
        return;
      }
      if (typing || e.repeat) {
        return;
      }
      // A pane the window is too narrow for stays a rail: the key does nothing until the window widens.
      const { forced } = railsFor(s, innerWidth);
      if (e.key === "[" && !forced.side) {
        dispatch({ type: "layout/toggleMin", pane: "side" });
      } else if (e.key === "]" && hasList(s) && !forced.list) {
        dispatch({ type: "layout/toggleMin", pane: "list" });
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [dispatch, registry]);
}

// Entering the app with nothing picked yet starts today's run once (the mockup's enterApp).
function useMorningRun() {
  const { state, dispatch } = useApp();
  const started = useRef(false);
  const inApp = state.auth.stage === "app";
  useEffect(() => {
    if (!inApp) {
      started.current = false;
      return;
    }
    const t = state.today;
    // Some jobs in but no run behind them (a run stopped by sign-out): the run starts again for the rest.
    if (started.current || state.work.tasks.some((x) => x.kind === "run") || t.runBlocked || t.arrived >= t.picks.length) {
      return;
    }
    started.current = true;
    startMorningRun(state, dispatch);
  }, [inApp, state, dispatch]);
}
