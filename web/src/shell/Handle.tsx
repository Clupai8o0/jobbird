import type { KeyboardEvent, PointerEvent } from "react";

// A drag edge between two panes. Drag to resize, double-click to reset, or focus it and use the arrow keys.
// onMove gets the pointer's x offset from where the drag began (or ±24 for a key); onEnd runs when it lets go.
export function Handle({ name, label, onStart, onMove, onEnd, onReset, inert = false }: {
  name: string;
  label: string;
  onStart: () => void;
  onMove: (dx: number) => void;
  onEnd?: () => void;
  onReset: () => void;
  inert?: boolean; // out of reach while something covers the page (an admin widget full screen)
}) {
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    const x0 = e.clientX;
    onStart();
    document.body.classList.add("is-resizing");
    const move = (ev: globalThis.PointerEvent) => onMove(ev.clientX - x0);
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      document.body.classList.remove("is-resizing");
      onEnd?.();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  function key(e: KeyboardEvent<HTMLDivElement>) {
    const arrow = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (arrow) {
      e.preventDefault(); // the shell's key handler skips prevented keys
      onStart();
      onMove(arrow * 24);
      onEnd?.();
    }
  }

  return (
    <div
      data-handle={name}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={down}
      onDoubleClick={onReset}
      onKeyDown={key}
      inert={inert}
    />
  );
}
