// Motion helpers shared by the gate and account screens: the reduced-motion check and the mockup's morph()
// (a view transition around a state change, a7 ~4090). With reduced motion or no View Transitions, the change
// just happens.
import { flushSync } from "react-dom";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Run `change` inside a view transition named `kind` (html[data-vt=kind] picks which elements move in the CSS).
// `change` must dispatch synchronously; flushSync makes React paint it before the new snapshot is taken.
export function morph(kind: string, change: () => void) {
  const root = document.documentElement;
  if (calm() || typeof document.startViewTransition !== "function" || root.dataset.vt) {
    change();
    return;
  }
  root.dataset.vt = kind;
  const done = () => {
    delete root.dataset.vt;
  };
  const t = document.startViewTransition(() => flushSync(change));
  t.ready.catch(() => {});
  t.finished.then(done, done);
}
