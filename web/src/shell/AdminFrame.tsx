// The admin side (#admin): its own menu and a main area the admin screen fills. Usage and money only.
import type { AdminView } from "../model/types";
import { Main } from "../screens/admin";
import { useApp } from "../store";
import { layoutChanged } from "../store/slices/layout";
import { Icon, type IconName } from "../ui/Icon";
import { toggleFullScreen } from "./commands";
import { Handle } from "./Handle";
import { useRef } from "react";

const NAV: { view: AdminView; label: string; icon: IconName }[] = [
  { view: "overview", label: "Overview", icon: "chart" },
  { view: "users", label: "People", icon: "people" },
  { view: "rules", label: "Credit rules", icon: "sliders" },
  { view: "log", label: "Cost log", icon: "list" },
];

export function AdminFrame() {
  const { state, dispatch } = useApp();
  const now = state.nav.adminView;
  const pending = state.credits.requests.length;
  const start = useRef(state.layout.adminSide);
  // A widget open full screen covers the menu: keep focus and clicks out of it until it closes (a7 3307).
  const covered = state.layout.wmax !== null;
  return (
    <div className="admin">
      <aside className="aside" style={{ width: state.layout.adminSide }} inert={covered}>
        <h1 className="wordmark">jobbird</h1>
        <p className="adminlabel">Admin</p>
        <nav className="nav" aria-label="Admin">
          {NAV.map((n) => (
            <button
              key={n.view}
              data-anav={n.view}
              className={now === n.view ? "now" : undefined}
              aria-current={now === n.view ? "page" : undefined}
              onClick={() => dispatch({ type: "nav/admin", view: n.view })}
            >
              <Icon name={n.icon} />
              {n.label}
              {n.view === "overview" && pending > 0 && <span className="n">{pending}</span>}
            </button>
          ))}
        </nav>
        <div className="work" />
        <div className="meta">
          <div className="mock">
            <button onClick={toggleFullScreen}>Full screen</button>
            {layoutChanged(state.layout) && (
              <>
                {" "}
                <button onClick={() => dispatch({ type: "layout/reset" })}>· Reset layout</button>
              </>
            )}
          </div>
          <div className="mock">
            Mock: <button onClick={() => dispatch({ type: "nav/role", role: "user" })}>back to the app</button>
          </div>
        </div>
      </aside>
      <Handle
        name="admin"
        inert={covered}
        label="Resize the menu. Use the left and right arrow keys."
        onStart={() => {
          start.current = state.layout.adminSide;
        }}
        onMove={(dx) => dispatch({ type: "layout/resizeAdmin", dx, start: start.current })}
        onReset={() => dispatch({ type: "layout/resetWidths" })}
      />
      <main className="adminmain" data-adminmain="">
        <Main />
      </main>
    </div>
  );
}
