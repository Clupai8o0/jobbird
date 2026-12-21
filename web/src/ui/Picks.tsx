// A row of checkbox chips (the mockup's picks()): job titles, places, levels. Used by setup step 3 and Account.
import { useState } from "react";

interface PicksProps {
  label: string; // names the group for screen readers ("Jobs")
  options: string[];
  chosen: string[];
  onToggle: (value: string, on: boolean) => void;
  tap?: boolean; // play the small press when one changes (setup only)
}

export function Picks({ label, options, chosen, onToggle, tap = false }: PicksProps) {
  // The last one changed, with a counter so pressing it again replays the press.
  const [last, setLast] = useState<{ value: string; n: number } | null>(null);
  return (
    <div className="picks" role="group" aria-label={label}>
      {options.map((o) => {
        const isNew = tap && last?.value === o;
        return (
          <label key={o} className={isNew ? "pick is-new" : "pick"}>
            <input
              type="checkbox"
              checked={chosen.includes(o)}
              onChange={(e) => {
                setLast({ value: o, n: (last?.n ?? 0) + 1 });
                onToggle(o, e.currentTarget.checked);
              }}
            />
            <span key={isNew ? `${o}:${last?.n}` : o}>{o}</span>
          </label>
        );
      })}
    </div>
  );
}
