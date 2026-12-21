// Which screen fills which pane. The shell mounts these; each screen agent only edits its own screens/<name>/ folder.
import type { ComponentType } from "react";
import type { View } from "../model/types";
import * as Account from "../screens/account";
import * as Apply from "../screens/apply";
import * as Credits from "../screens/credits";
import * as Learned from "../screens/learned";
import * as People from "../screens/people";
import * as Today from "../screens/today";

export interface ScreenParts {
  ListHead?: ComponentType; // inside .listhead, before the fold button (views with a list only)
  List?: ComponentType; // inside .rows
  Sheet: ComponentType; // inside main.sheet
}

export const SCREENS: Record<View, ScreenParts> = {
  today: Today,
  saved: Apply,
  people: People,
  learned: Learned,
  credits: Credits,
  account: Account,
};

export const LIST_LABEL: Partial<Record<View, string>> = { today: "Jobs", saved: "Jobs to apply to", people: "Companies" };
