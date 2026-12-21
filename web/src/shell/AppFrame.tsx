// The user app: menu | list | sheet, with drag handles between them (the mockup's .app and applyLayout, a7 3355).
import { useRef } from "react";
import { useApp } from "../store";
import { hasList } from "../store/selectors";
import type { Pane } from "../model/types";
import { Handle } from "./Handle";
import { MinButton } from "./MinButton";
import { LIST_LABEL, SCREENS } from "./screens";
import { SideMenu } from "./SideMenu";
import { paneWidths, railsFor } from "./useRails";
import { useWindowWidth } from "./useWindowWidth";

const HANDLE_LABEL = "Resize panes. Use the left and right arrow keys.";

export function AppFrame() {
  const { state, dispatch } = useApp();
  const L = state.layout;
  const view = state.nav.view;
  const screen = SCREENS[view];
  const withList = hasList(state) && !!screen.List;
  const vw = useWindowWidth();
  const rails = railsFor(state, vw);
  const w = paneWidths(L, rails, withList, vw);
  // A drag starts from the widths on screen, which can be smaller than the saved ones in a narrow window.
  const start = useRef({ side: w.side, list: w.list });
  const begin = () => {
    start.current = { side: w.side, list: w.list };
  };
  const resize = (a: Pane, b: Pane) => (dx: number) => dispatch({ type: "layout/resize", a, b, dx, start: start.current });
  const reset = () => dispatch({ type: "layout/resetWidths" });
  const ListHead = screen.ListHead;
  const List = screen.List;
  const Sheet = screen.Sheet;
  const next: Pane = withList ? "list" : "sheet";

  return (
    <div className="app" style={{ minWidth: w.appMin }}>
      <SideMenu width={w.sideW} />
      {!rails.sideMin && !(next === "list" && rails.listMin) && <Handle name="a" label={HANDLE_LABEL} onStart={begin} onMove={resize("side", next)} onReset={reset} />}
      {withList && List && (
        <>
          <section className="listpane" data-pane="list" aria-label={LIST_LABEL[view]} style={{ width: w.listW }}>
            <div className="listhead">
              {ListHead && <ListHead />}
              <div className="panetools">
                <MinButton pane="list" />
              </div>
            </div>
            <div className="rows">
              <List />
            </div>
          </section>
          {!rails.listMin && <Handle name="b" label={HANDLE_LABEL} onStart={begin} onMove={resize("list", "sheet")} onReset={reset} />}
        </>
      )}
      <main className="sheet" data-pane="sheet" key={view}>
        <Sheet />
      </main>
    </div>
  );
}
