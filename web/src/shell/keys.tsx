import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";

// A screen's keyboard handler. Return true when the key was used. `typing` is true in an input, textarea or select:
// most keys should do nothing then (the mockup's note line is the exception: Enter saves, Escape closes).
export type ScreenKeyHandler = (e: KeyboardEvent, typing: boolean) => boolean;

type Registry = { current: ScreenKeyHandler | null };
const KeysContext = createContext<Registry>({ current: null });

export function KeysProvider({ children }: { children: ReactNode }) {
  const registry = useRef<ScreenKeyHandler | null>(null);
  return <KeysContext.Provider value={registry}>{children}</KeysContext.Provider>;
}

export const useKeyRegistry = () => useContext(KeysContext);

// Register the open screen's keys (y/n/s/u/a/o/c, j/k, arrows, 1-5, reason digits ...). Only the sheet of the open
// view should call this; the shell already handles [ and ], the resize handles, and ignores Cmd/Ctrl/Alt chords.
export function useScreenKeys(handler: ScreenKeyHandler) {
  const registry = useKeyRegistry();
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const fn: ScreenKeyHandler = (e, typing) => latest.current(e, typing);
    registry.current = fn;
    return () => {
      if (registry.current === fn) {
        registry.current = null;
      }
    };
  }, [registry]);
}

export const isTyping = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
