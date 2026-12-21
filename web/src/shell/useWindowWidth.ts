import { useEffect, useState } from "react";

// The window's width, updated on resize. The pane math shrinks the list, then the menu, to keep the sheet 520px.
export function useWindowWidth() {
  const [w, setW] = useState(() => innerWidth);
  useEffect(() => {
    const on = () => setW(innerWidth);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return w;
}
