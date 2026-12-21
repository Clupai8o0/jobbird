import { useEffect } from "react";

// Put data-* attributes on <body> while a component is mounted. fieldguide.css keys many styles off them
// (body[data-detail=wait] .dock, body[data-listmin="1"] .row, ...). Values: strings; undefined removes the attribute.
export function useBodyData(attrs: Record<string, string | undefined>) {
  const key = JSON.stringify(attrs);
  useEffect(() => {
    const b = document.body;
    const set = JSON.parse(key) as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(set)) {
      if (v === undefined) {
        delete b.dataset[k];
      } else {
        b.dataset[k] = v;
      }
    }
    return () => {
      for (const k of Object.keys(set)) {
        delete b.dataset[k];
      }
    };
  }, [key]);
}
