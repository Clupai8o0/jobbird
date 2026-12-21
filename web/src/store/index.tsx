// The one store: React context + useReducer over the slices in ./slices (one file each, one owner each).
// Saved to localStorage under a versioned key; preview links save nothing.
import { createContext, useContext, useEffect, useMemo, useReducer, useRef, type Dispatch, type ReactNode } from "react";
import { parseHash } from "../shell/routes";
import { slice as account } from "./slices/account";
import { slice as admin } from "./slices/admin";
import { slice as apply } from "./slices/apply";
import { isPreview, slice as auth } from "./slices/auth";
import { slice as credits } from "./slices/credits";
import { slice as jobs } from "./slices/jobs";
import { slice as layout } from "./slices/layout";
import { slice as learned } from "./slices/learned";
import { slice as nav } from "./slices/nav";
import { slice as people } from "./slices/people";
import { slice as today } from "./slices/today";
import { slice as work } from "./slices/work";
import type { AppAction, RootState, Slice } from "./types";

export type { AppAction, RootState } from "./types";

// Bump the version when a saved shape changes in a way load() can't read; old saves are then ignored.
export const STORAGE_KEY = "jobbird-app-v1";

const SLICES: { [K in keyof RootState]: Slice<RootState[K]> } = { nav, layout, work, jobs, auth, today, learned, apply, people, credits, account, admin };
const KEYS = Object.keys(SLICES) as (keyof RootState)[];

function initialState(): RootState {
  return Object.fromEntries(KEYS.map((k) => [k, SLICES[k].initial()])) as unknown as RootState;
}

function readSaved(): Partial<Record<keyof RootState, unknown>> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return raw && raw.v === 1 && raw.slices ? raw.slices : {};
  } catch {
    return {};
  }
}

function loadState(saved: Partial<Record<keyof RootState, unknown>>): RootState {
  const base = initialState();
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const s = SLICES[k] as Slice<unknown>;
    const raw = saved[k];
    if (raw === undefined || raw === null) {
      out[k] = base[k];
    } else if (s.load) {
      out[k] = s.load(raw, base[k]);
    } else {
      out[k] = typeof raw === "object" ? { ...(base[k] as object), ...(raw as object) } : base[k];
    }
  }
  return out as unknown as RootState;
}

function writeState(state: RootState) {
  const slices: Record<string, unknown> = {};
  for (const k of KEYS) {
    const s = SLICES[k] as Slice<unknown>;
    const part = s.save ? s.save(state[k]) : state[k];
    if (part !== null) {
      slices[k] = part;
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, slices }));
  } catch {
    // A private window can refuse storage. The app still works for this visit.
  }
}

// Every slice sees every action, with the whole state from before it.
export function rootReducer(state: RootState, action: AppAction): RootState {
  if (action.type === "store/replace") {
    return action.state;
  }
  if (action.type === "auth/signedOut") {
    // Signing out stops every unfinished task the same way a Stop does, so each slice rolls its status back and
    // the credits slice refunds the charge. Nothing is left busy with no task behind it.
    const live = state.work.tasks.filter((t) => t.status === "queued" || t.status === "running" || t.status === "blocked" || t.status === "failed");
    state = live.reduce((acc, t) => slicesReduce(acc, { type: "work/cancel", id: t.id }), state);
  }
  return slicesReduce(state, action);
}

function slicesReduce(state: RootState, action: AppAction): RootState {
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const k of KEYS) {
    const s = SLICES[k] as Slice<unknown>;
    next[k] = s.reduce(state[k], action, state);
    changed ||= next[k] !== state[k];
  }
  return changed ? (next as unknown as RootState) : state;
}

// Start-up: read the hash and storage, then let every slice react to app/boot (the mockup's preview links).
function boot(): RootState {
  const route = parseHash(location.hash);
  const saved = readSaved();
  const signedIn = Boolean((saved.auth as { signedIn?: boolean } | undefined)?.signedIn);
  const base = isPreview(route, signedIn) ? initialState() : loadState(saved);
  return rootReducer(base, { type: "app/boot", route, signedIn });
}

interface Store {
  state: RootState;
  dispatch: Dispatch<AppAction>;
}

const StoreContext = createContext<Store | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, rawDispatch] = useReducer(rootReducer, undefined, boot);
  // Read by dispatch, which is made once.
  const preview = useRef(state.auth.preview);
  preview.current = state.auth.preview;

  // Deleting the account wipes what's saved before the slices reset. A preview never touches the real save: its
  // delete only resets the sample, and signing in (or starting setup) from it loads the saved account first, so a
  // returning person isn't treated as new and the real account isn't overwritten by the preview's setup.
  const dispatch = useMemo<Dispatch<AppAction>>(
    () => (action) => {
      if (action.type === "account/deleted" && !preview.current) {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          // Nothing saved to remove.
        }
      }
      if ((action.type === "auth/signedIn" || action.type === "auth/setupStart") && preview.current) {
        preview.current = false;
        const saved = loadState(readSaved());
        rawDispatch({ type: "store/replace", state: { ...saved, auth: { ...saved.auth, stage: "signin", preview: false } } });
      }
      rawDispatch(action);
    },
    [],
  );

  // Save a moment after changes settle. Preview links show sample data and never overwrite the real save.
  useEffect(() => {
    if (state.auth.preview) {
      return;
    }
    const timer = setTimeout(() => writeState(state), 150);
    return () => clearTimeout(timer);
  }, [state]);

  const store = useMemo(() => ({ state, dispatch }), [state, dispatch]);
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

// The whole state and dispatch. Read with the selectors in ./selectors and each slice file.
export function useApp(): Store {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error("useApp needs <AppProvider> above it");
  }
  return store;
}
