import { useEffect, useRef } from "react";
import { Wren } from "./wren.js";

// The fairy-wren next to the name: calm, stays on the ground, never follows the cursor. Click it to make it chirp.
export default function HeaderWren() {
  const stage = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bird = new Wren(stage.current!, { size: 40, fly: false, follow: false, calm: true, floor: 0, depth: false });
    return () => bird.destroy();
  }, []);
  return <span className="wren-stage" ref={stage} aria-hidden="true" />;
}
