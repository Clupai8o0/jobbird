import { NEXT_RUN } from "../data/today";
import type { View } from "../model/types";
import { useApp } from "../store";
import { navCounts } from "../store/selectors";
import { initialOf } from "../store/slices/account";
import { layoutChanged } from "../store/slices/layout";
import { Icon, type IconName } from "../ui/Icon";
import HeaderWren from "../wren/HeaderWren";
import { TaskCards } from "./TaskCards";
import { useRails } from "./useRails";
import { toggleFullScreen } from "./commands";
import { MinButton } from "./MinButton";

// Primary: the three stages. Secondary, at the foot beside the account: Learned, and Credits showing the balance.
const NAV: { view: View; label: string; icon: IconName }[] = [
  { view: "today", label: "Today", icon: "sun" },
  { view: "saved", label: "Apply", icon: "doc" },
  { view: "people", label: "People", icon: "people" },
];
const FOOT: { view: View; label: string; icon: IconName }[] = [
  { view: "learned", label: "Learned", icon: "leaf" },
  { view: "credits", label: "Credits", icon: "coin" },
];

// The left menu: name and wren, the views, background work, and the account button.
export function SideMenu({ width }: { width: number }) {
  const { state, dispatch } = useApp();
  const counts = navCounts(state);
  const min = useRails().sideMin;
  const view = state.nav.view;
  const go = (v: View) => dispatch({ type: "nav/view", view: v });
  const name = state.account.account.name;
  const idle = state.work.tasks.length === 0;
  const log = state.today.runBlocked ? "Today's search didn't run." : state.work.log;

  return (
    <aside className="side" data-pane="side" style={{ width }}>
      <div className="sidetop">
        {!min && (
          <div className="brand">
            <h1 className="wordmark">jobbird</h1>
            <HeaderWren />
          </div>
        )}
        <MinButton pane="side" />
      </div>
      <nav className="nav" aria-label="Main">
        {NAV.map((n) => (
          <NavButton key={n.view} item={n} count={counts[n.view as "today" | "saved" | "people"]} />
        ))}
      </nav>
      <div className="work" aria-live="polite">
        <TaskCards tasks={state.work.tasks} />
        {idle && (
          <p className="idle">
            {log} Next run at {NEXT_RUN}.
          </p>
        )}
        <p className="lowline">{counts.credits ? "Running low on credits" : "Out of credits"}</p>
      </div>
      <div className="meta">
        {state.auth.demo && <DemoRow />}
        <nav className="nav nav-foot" aria-label="More">
          {FOOT.map((n) => (
            <NavButton key={n.view} item={n} count={n.view === "credits" ? counts.credits : ""} isNew={n.view === "learned" && Boolean(counts.learnedNew)} />
          ))}
        </nav>
        <button
          className={view === "account" ? "whoami now" : "whoami"}
          data-nav="account"
          aria-current={view === "account" ? "page" : undefined}
          aria-label={min ? "Account" : undefined}
          title={min ? "Account" : undefined}
          onClick={() => go("account")}
        >
          <span className="ava" aria-hidden="true">
            {initialOf(name)}
          </span>
          <span className="who-name">{name}</span>
          <span className="who-more">Account</span>
        </button>
      </div>
    </aside>
  );
}

function NavButton({ item, count, isNew = false }: { item: { view: View; label: string; icon: IconName }; count: number | string; isNew?: boolean }) {
  const { state, dispatch } = useApp();
  const now = state.nav.view === item.view;
  const min = useRails().sideMin;
  return (
    <button
      data-nav={item.view}
      className={now ? "now" : undefined}
      aria-current={now ? "page" : undefined}
      aria-label={min ? item.label : undefined}
      title={min ? item.label : undefined}
      onClick={() => dispatch({ type: "nav/view", view: item.view })}
    >
      <Icon name={item.icon} />
      {item.label}
      {isNew ? <span className="new">New</span> : count !== "" && <span className="n">{count}</span>}
    </button>
  );
}

// The mockup's demo buttons (#demo only). Each slice decides what its demo/* action does.
function DemoRow() {
  const { state, dispatch } = useApp();
  return (
    <div className="mock demo-row">
      Demo: <button onClick={() => dispatch({ type: "demo/replay" })}>replay</button> · <button onClick={() => dispatch({ type: "demo/finish" })}>finish list</button> ·{" "}
      <button onClick={() => dispatch({ type: "demo/useUp" })}>use up credits</button> · <button onClick={() => dispatch({ type: "nav/role", role: "admin" })}>admin view</button> ·{" "}
      <button onClick={toggleFullScreen}>full screen</button>
      {layoutChanged(state.layout) && (
        <>
          {" "}
          · <button onClick={() => dispatch({ type: "layout/reset" })}>reset layout</button>
        </>
      )}
    </div>
  );
}
