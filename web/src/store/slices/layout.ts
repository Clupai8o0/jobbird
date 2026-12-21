// Pane widths, the minimised rails and the admin widget order. Owned by the shell. Fully implemented.
// The three panes always sit menu | list | sheet: resize and minimise only, no reordering.
import type { Layout, Pane, Widget } from "../../model/types";
import type { AppAction, Slice } from "../types";

export type LayoutState = Layout;

export const LIMITS = { side: [170, 340], list: [230, 520] } as const;
export const RAIL = 56; // width of a minimised menu or list
export const SHEET_MIN = 520; // the job pane keeps at least this, however small the window
export const RESIZE_STEP = 24; // arrow keys on a handle

export const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export const layoutDefaults = (): LayoutState => ({
  side: 224,
  list: 304,
  sideMin: false,
  listMin: false,
  widgets: ["chart", "services", "requests"],
  wmax: null,
  adminSide: 224,
});

export type LayoutAction =
  | { type: "layout/resize"; a: Pane; b: Pane; dx: number; start: { side: number; list: number } }
  | { type: "layout/resizeAdmin"; dx: number; start: number }
  | { type: "layout/resetWidths" }
  | { type: "layout/reset" }
  | { type: "layout/toggleMin"; pane: "side" | "list" }
  | { type: "layout/moveWidget"; widget: Widget; over: Widget }
  | { type: "layout/maxWidget"; widget: Widget | null };

const fixed = (p: Pane): p is "side" | "list" => p !== "sheet";

function reduce(s: LayoutState, a: AppAction): LayoutState {
  switch (a.type) {
    case "layout/resize": {
      // Between two fixed panes the width moves from one to the other; next to the sheet only the fixed one changes.
      if (fixed(a.a) && fixed(a.b)) {
        const next = clamp(a.start[a.a] + a.dx, LIMITS[a.a]);
        return { ...s, [a.a]: next, [a.b]: clamp(a.start[a.b] - (next - a.start[a.a]), LIMITS[a.b]) };
      }
      if (fixed(a.a)) {
        return { ...s, [a.a]: clamp(a.start[a.a] + a.dx, LIMITS[a.a]) };
      }
      if (fixed(a.b)) {
        return { ...s, [a.b]: clamp(a.start[a.b] - a.dx, LIMITS[a.b]) };
      }
      return s;
    }
    case "layout/resizeAdmin":
      return { ...s, adminSide: clamp(a.start + a.dx, LIMITS.side) };
    case "layout/resetWidths": {
      const d = layoutDefaults();
      return { ...s, side: d.side, list: d.list, adminSide: d.adminSide };
    }
    case "layout/reset":
      return layoutDefaults();
    case "layout/toggleMin":
      return a.pane === "side" ? { ...s, sideMin: !s.sideMin } : { ...s, listMin: !s.listMin };
    case "layout/moveWidget": {
      const widgets = [...s.widgets];
      const i = widgets.indexOf(a.widget);
      const j = widgets.indexOf(a.over);
      if (i < 0 || j < 0) {
        return s;
      }
      [widgets[i], widgets[j]] = [widgets[j], widgets[i]];
      return { ...s, widgets };
    }
    case "layout/maxWidget":
      return { ...s, wmax: a.widget };
    case "account/deleted":
      return layoutDefaults();
    default:
      return s;
  }
}

// A saved layout from an older version, or edited by hand, can't break the page.
function load(raw: unknown, base: LayoutState): LayoutState {
  const saved = raw as Partial<LayoutState> | null;
  if (!saved || typeof saved !== "object") {
    return base;
  }
  // Older layouts listed a "top" widget that no longer exists: keep the known widgets in their saved order.
  const known = base.widgets;
  const kept = Array.isArray(saved.widgets) ? saved.widgets.filter((w, i, all): w is Widget => known.includes(w) && all.indexOf(w) === i) : [];
  const widgets = kept.length === known.length ? kept : base.widgets;
  const size = (v: unknown, limits: readonly [number, number], fallback: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, limits) : fallback);
  return {
    ...base,
    widgets,
    side: size(saved.side, LIMITS.side, base.side),
    list: size(saved.list, LIMITS.list, base.list),
    adminSide: size(saved.adminSide, LIMITS.side, base.adminSide),
    sideMin: saved.sideMin === true,
    listMin: saved.listMin === true,
    wmax: saved.wmax && widgets.includes(saved.wmax) ? saved.wmax : null,
  };
}

export const slice: Slice<LayoutState> = { initial: layoutDefaults, reduce, load };

// Anything changed from the defaults: shows the "Reset layout" links.
export function layoutChanged(s: LayoutState): boolean {
  const d = layoutDefaults();
  return s.sideMin || s.listMin || s.side !== d.side || s.list !== d.list || s.adminSide !== d.adminSide || s.widgets.join() !== d.widgets.join();
}
