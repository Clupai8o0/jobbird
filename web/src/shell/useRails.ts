import { useApp } from "../store";
import { hasList } from "../store/selectors";
import { LIMITS, RAIL, SHEET_MIN } from "../store/slices/layout";
import type { RootState } from "../store/types";
import { useWindowWidth } from "./useWindowWidth";

export type Rails = {
  sideMin: boolean; // the menu shows as a rail, saved or forced
  listMin: boolean;
  forced: { side: boolean; list: boolean }; // folded only because the window is too narrow; its button is disabled
};

const GUTTER = 32; // .app's side padding plus the two handles

// Which panes show as rails. The saved choice, plus: when the window can't fit the panes at their narrowest beside
// the 520px sheet, the list folds to a rail, then the menu. At 800px that leaves menu | rail | sheet, with no
// sideways scroll. Widening the window brings the saved layout back; nothing is saved by it.
export function railsFor(state: RootState, windowWidth: number): Rails {
  const L = state.layout;
  const withList = hasList(state);
  const need = (sideMin: boolean, listMin: boolean) => (sideMin ? RAIL : LIMITS.side[0]) + (withList ? (listMin ? RAIL : LIMITS.list[0]) : 0) + SHEET_MIN + GUTTER;
  let { sideMin, listMin } = L;
  const forced = { side: false, list: false };
  if (withList && !listMin && need(sideMin, false) > windowWidth) {
    listMin = forced.list = true;
  }
  if (!sideMin && need(false, listMin) > windowWidth) {
    sideMin = forced.side = true;
  }
  return { sideMin, listMin, forced };
}

export function useRails(): Rails {
  const { state } = useApp();
  return railsFor(state, useWindowWidth());
}

// The widths to draw: the saved ones, shrunk (list first, then menu) when the window can't fit them beside the sheet.
export function paneWidths(L: { side: number; list: number }, rails: Rails, withList: boolean, windowWidth: number) {
  const room = windowWidth - GUTTER - SHEET_MIN;
  let { side, list } = L;
  const over = (rails.sideMin ? RAIL : side) + (withList ? (rails.listMin ? RAIL : list) : 0) - room;
  if (over > 0) {
    const fromList = withList && !rails.listMin ? Math.min(over, list - LIMITS.list[0]) : 0;
    list -= fromList;
    side = Math.max(LIMITS.side[0], side - (over - fromList));
  }
  const sideW = rails.sideMin ? RAIL : side;
  const listW = rails.listMin ? RAIL : list;
  // Only below about 660px (two rails and the sheet) does the app stop shrinking.
  return { side, list, sideW, listW, appMin: sideW + (withList ? listW : 0) + SHEET_MIN + GUTTER };
}
