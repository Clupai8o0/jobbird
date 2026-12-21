import { useApp } from "../store";
import { Icon } from "../ui/Icon";
import { useRails } from "./useRails";

// The fold button at the top of the menu ([) and the list (]).
export function MinButton({ pane }: { pane: "side" | "list" }) {
  const { dispatch } = useApp();
  const rails = useRails();
  const on = pane === "side" ? rails.sideMin : rails.listMin;
  const forced = rails.forced[pane];
  const name = pane === "side" ? "menu" : "list";
  const key = pane === "side" ? "[" : "]";
  return (
    <button
      className="pt"
      data-min={pane}
      aria-expanded={!on}
      aria-label={`${on ? "Show" : "Minimise"} the ${name}`}
      title={forced ? `Widen the window to show the ${name}` : `${on ? "Show" : "Minimise"} the ${name} (${key})`}
      disabled={forced}
      onClick={() => dispatch({ type: "layout/toggleMin", pane })}
    >
      <Icon name={on ? "unfold" : "fold"} />
    </button>
  );
}
