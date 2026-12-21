// Small pieces the Apply tabs share.
import { useEffect, useRef } from "react";
import type { AnswerSource, Fact, Task } from "../../model/types";
import { progressOf } from "../../store/slices/work";

// The job ad split into paragraphs, short lines as headings (the mockup's renderJob).
export function adParas(desc: string): { t: string; h: boolean }[] {
  const isHead = (t: string) => t.length < 40 && !/[.:;,]$/.test(t);
  const paras = desc
    .split(/\n{2,}/)
    .map((t) => t.replace(/\n/g, " ").trim())
    .filter(Boolean);
  const out = paras.filter((t, i) => !(isHead(t) && paras[i + 1] && isHead(paras[i + 1]))).map((t) => ({ t, h: isHead(t) }));
  if (desc.length >= 1500 && out.length) {
    out[out.length - 1] = { ...out[out.length - 1], t: `${out[out.length - 1].t}…` };
  }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// An ISO time or YYYY-MM-DD as "6 Nov".
export function fmtDay(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// Where an answer came from, in plain words.
export function sourceLabel(k: string, src: AnswerSource, facts: Fact[]): { text: string; none: boolean } {
  if (k === "cv") {
    return { text: "The CV for this job", none: false };
  }
  switch (src.kind) {
    case "cv":
      return { text: `From your CV: "${src.line}"`, none: false };
    case "fact": {
      if (src.factId.startsWith("account:")) {
        return { text: "From your account details", none: false };
      }
      if (src.factId.startsWith("setup:")) {
        return { text: "From what you told jobbird at setup", none: false };
      }
      const f = facts.find((x) => x.id === src.factId);
      return f ? { text: `From your facts: "${f.text}"`, none: false } : { text: "That fact was removed. Check this answer.", none: true };
    }
    case "typed":
      return { text: "You typed it", none: false };
    default:
      return { text: "No source: please answer. jobbird won't guess.", none: true };
  }
}

// A progress bar that follows a task smoothly between its step updates.
export function Meter({ task }: { task: Task }) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = (now: number) => {
      const p = progressOf(task, now);
      if (bar.current) {
        bar.current.style.width = `${(p * 100).toFixed(1)}%`;
      }
      if (p < 1 && task.status === "running") {
        frame = requestAnimationFrame(draw);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [task]);
  return (
    <i className="meter" aria-hidden="true">
      <i ref={bar} />
    </i>
  );
}

// The words for where a running task is ("Rewording lines for this job, 6 of 14").
export function stepText(t: Task): string {
  const s = t.steps[Math.max(0, t.progress.step)];
  if (!s) {
    return t.title;
  }
  return s.of ? `${s.t}, ${t.progress.count} of ${s.of}` : s.t;
}
