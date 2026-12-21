import { useEffect, useRef } from "react";
import type { Task } from "../model/types";
import { progressOf } from "../store/slices/work";

const REVEAL_MS = 420; // the step being worked on writes itself in, left to right

// How far the current step's text has been written in (0-1), from the time since that step began.
function revealOf(t: Task, now: number): number {
  if (t.startedAt === null || t.status === "done") {
    return 1;
  }
  let left = now - t.startedAt;
  for (let i = 0; i < t.steps.length - 1 && left >= t.steps[i].ms; i += 1) {
    left -= t.steps[i].ms;
  }
  return Math.min(1, Math.max(0, left / REVEAL_MS));
}

// The wren flying the arc while a task works (template[data-tpl=agent] in the mockup). The same frame loop writes
// in the current step's text (--reveal): a CSS animation froze on its first frame wherever the page's animation
// clock stalls (headless Chrome), leaving the line clipped to a letter.
function Flight({ agent }: { agent: Task }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.closest<HTMLElement>(".agent");
    if (!el) {
      return;
    }
    let frame = 0;
    const draw = () => {
      const p = progressOf(agent, performance.now());
      el.style.setProperty("--p", p.toFixed(4));
      el.style.setProperty("--reveal", revealOf(agent, performance.now()).toFixed(3));
      if (p < 1) {
        frame = requestAnimationFrame(draw);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [agent]);
  return (
    <div className="flight agent-art" aria-hidden="true" ref={box}>
      <svg className="line" viewBox="0 0 176 46" width="176" height="46">
        <path className="sky" d="M2,40 C44,4 132,4 174,40" />
        <path className="flown" pathLength="1" d="M2,40 C44,4 132,4 174,40" />
      </svg>
      <svg className="wren" viewBox="0 0 32 24">
        <path fill="currentColor" d="M8 15C8 10.500 12 8 16.500 8c2.500 0 4.500 1 6 2.500l4.500 1-3.600 1.700C23 17.500 19.500 20 15.500 20 11 20 8 18.500 8 15z" />
        <path fill="currentColor" d="M9.500 15 2 6.500l2.600-1.300L12 12z" />
        <path className="wing" fill="currentColor" d="M13 12c-.5-5 1.500-9 6-11 .5 4.500-.5 9-3 12.500z" />
        <circle cx="20.500" cy="11" r="1" fill="#fbfbf6" />
      </svg>
    </div>
  );
}

function AgentCard({ agent }: { agent: Task }) {
  const { status, progress } = agent;
  const finished = status === "done";
  const cls = ["agent", `is-${agent.kind}`, status === "running" || finished ? "is-running" : "", finished ? "is-finished" : "", status === "blocked" || status === "failed" ? "is-stopped" : ""].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <div className="agent-title">{agent.title}</div>
      <div className="wait" data-a-wait="">
        {agent.why || "Waiting its turn"}
      </div>
      <Flight agent={agent} />
      <ol className="steps" data-a-steps="">
        {agent.steps.map((s, i) => {
          const state = finished || i < progress.step ? "done" : i === progress.step ? "now" : "todo";
          const cnt = s.of && (state === "done" ? `${s.of} of ${s.of}` : state === "now" ? `${progress.count} of ${s.of}` : "");
          return (
            <li key={i} className={state}>
              <svg className="tk" viewBox="0 0 12 12" aria-hidden="true">
                <path pathLength="1" d="M2 6.5 5 9.5 10 3" />
              </svg>
              <span className="txt">{s.t}</span> <span className="cnt">{cnt || ""}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Every task in the queue, in the side menu. (The mockup calls them agents; the CSS keeps its .agent classes.)
export function TaskCards({ tasks }: { tasks: Task[] }) {
  return (
    <div data-list="agents">
      {tasks.map((t) => (
        <AgentCard key={t.id} agent={t} />
      ))}
    </div>
  );
}
