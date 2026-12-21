// Today's sheet: the open job (a7 896-916), or the wait, done and paused screens (917-934), and the dock with the
// footer and the answer bar (968-1001). Keys: Y yes, N no, L later (S too), J/K or arrows move, U undo, A note,
// 1-7 reasons after a no, O opens the job on LinkedIn.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { day, jobFacts } from "../../data/jobs";
import { REASONS } from "../../data/today";
import type { JobView, ReasonKey, VerdictKind } from "../../model/types";
import { useScreenKeys } from "../../shell/keys";
import { useBodyData } from "../../shell/useBodyData";
import { useApp } from "../../store";
import { selectDetail } from "../../store/selectors";
import { appForJob } from "../../store/slices/apply";
import { FIT_LABEL, jobOf, rankingOf } from "../../store/slices/jobs";
import { decisionOf, isCarried, lastOp } from "../../store/slices/today";
import { Icon } from "../../ui/Icon";
import { Logo } from "../../ui/Logo";
import { useTodayActions, workOf } from "./actions";
import { useHandoff, useLearning, useNudge, useReplay } from "./hooks";
import { DoneBar, DoneScreen, PausedBar, PausedScreen, WaitScreen, shownBlock } from "./States";
import "./today.css";

// The ad as paragraphs; short lines without an end stop read as headings (the mockup's renderArticle).
function Desc({ text }: { text: string }) {
  const isHead = (t: string) => t.length < 40 && !/[.:;,]$/.test(t);
  const paras = text
    .split(/\n{2,}/)
    .map((t) => t.replace(/\n/g, " ").trim())
    .filter(Boolean);
  const shown = paras.filter((t, i) => !(isHead(t) && paras[i + 1] && isHead(paras[i + 1])));
  return (
    <div className="desc">
      {shown.map((t, i) => (
        <p key={i} className={isHead(t) ? "h" : ""}>
          {t}
          {text.length >= 1500 && i === shown.length - 1 ? "…" : ""}
        </p>
      ))}
    </div>
  );
}

function Article({ job }: { job: JobView }) {
  const { state } = useApp();
  const ranking = rankingOf(state.jobs, job.id);
  return (
    <article className="article">
      <div className="head">
        <div>
          <h2 className="jt">{job.main}</h2>
          {job.sub && <p className="sub">{job.sub}</p>}
          <p className="who">
            <span>
              {job.company}, {job.city}
            </span>{" "}
            {ranking && (
              <span className="pill" data-band={ranking.band}>
                {FIT_LABEL[ranking.band]}
              </span>
            )}{" "}
            <a className="s" href={job.url} target="_blank" rel="noopener noreferrer">
              <Icon name="open" />
              Open on LinkedIn <kbd>O</kbd>
            </a>
          </p>
        </div>
        <Logo name={job.company} src={job.logo} large />
      </div>
      {ranking?.band === "wildcard" && <p className="wild">Wildcard: outside what you usually pick. Your answer tells jobbird whether to widen.</p>}
      <div className="why">
        <h3>Why it suits you</h3>
        <p>{ranking?.reason ?? "jobbird hasn't ranked this job yet."}</p>
        {ranking?.unknown && (
          <p className="unknown">
            <Icon name="warn" />
            <span>{ranking.unknown}</span>
          </p>
        )}
      </div>
      <p className="facts">{jobFacts(job)}</p>
      <div className="ad">
        <h3>The job ad</h3>
        <Desc text={job.desc} />
      </div>
    </article>
  );
}

type FootMode = "none" | "hint" | "flash" | "yes" | "no" | "skip";

// The footer: what just happened to the last job answered, and how to take it back.
function Foot({ mode, noteRef, closeNote }: { mode: FootMode; noteRef: RefObject<HTMLInputElement | null>; closeNote: (keep: boolean) => void }) {
  const { state, dispatch } = useApp();
  const t = state.today;
  const { undo } = useTodayActions();
  const op = lastOp(t);
  const job = op ? jobOf(state.jobs, op.jobId) : null;
  const d = op ? decisionOf(t, op.jobId) : null;
  const company = job?.company ?? "";
  const openNote = () => op && dispatch({ type: "today/note", open: true, jobId: op.jobId });
  const tag = (k: ReasonKey) => op && dispatch({ type: "today/tag", jobId: op.jobId, tag: k, at: new Date().toISOString() });

  if (t.note) {
    return (
      <div className="foot" aria-live="polite">
        <span className="say">Note on {company}:</span>
        <input
          className="note"
          ref={noteRef}
          maxLength={1500}
          aria-label={`Note on ${company}`}
          placeholder="Type a note, then press Enter"
          defaultValue={d?.note ?? ""}
          autoFocus
          onBlur={() => closeNote(true)}
        />
        <button className="s" onMouseDown={(e) => e.preventDefault()} onClick={() => closeNote(true)}>
          Save note
        </button>
      </div>
    );
  }

  const tools = (withNote: boolean) => (
    <div className="push">
      {withNote && (
        <button className="s" data-act="note" onClick={openNote}>
          <Icon name="note" />
          {d?.note ? "Edit note" : "Note"} <kbd>A</kbd>
        </button>
      )}
      <button className="s" data-act="undo" onClick={undo}>
        <Icon name="undo" />
        Undo <kbd>U</kbd>
      </button>
    </div>
  );

  let body: ReactNode = null;
  if (mode === "flash") {
    body = <span className="say">{state.nav.flash}</span>;
  } else if (mode === "yes") {
    body = (
      <>
        <span className="say">Saved {company}. It's in Apply.</span>
        {tools(true)}
      </>
    );
  } else if (mode === "no") {
    body = (
      <>
        <span className="say foot-why">
          {job && <Logo name={job.company} src={job.logo} />}
          Why not {company}? <span className="opt">(optional)</span>
        </span>
        {tools(true)}
        <div className="chips" role="group" aria-label={`Why not ${company}`}>
          {(Object.keys(REASONS) as ReasonKey[]).map((k) => {
            const on = d?.reasons.includes(k) ?? false;
            return (
              <button key={k} type="button" className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => tag(k)}>
                <kbd>{k}</kbd>
                {REASONS[k]}
              </button>
            );
          })}
        </div>
      </>
    );
  } else if (mode === "skip") {
    body = (
      <>
        <span className="say">Later for {company}. It stays in your list, tomorrow too.</span>
        {tools(false)}
      </>
    );
  }
  return (
    <div className={mode === "no" ? "foot foot-asking" : "foot"} aria-live="polite">
      {body}
    </div>
  );
}

// Changing a yes that already has a CV or answers asks first (decision 4). Nothing is deleted either way.
function ConfirmBar() {
  const { state, dispatch } = useApp();
  const { answer } = useTodayActions();
  const c = state.today.confirm!;
  const job = jobOf(state.jobs, c.jobId);
  const w = workOf(appForJob(state.apply, c.jobId));
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus();
  }, []);
  const company = job?.company ?? "this job";
  const what = w?.cv && w.answers ? "the CV and answers you made" : w?.cv ? "the CV you made" : w?.answers ? "the answers you made" : "the work started";
  const busy = w?.busy ? " Work still running for it stops." : "";
  return (
    <div className="bar bar-confirm" role="alertdialog" aria-labelledby="confirm-q" aria-describedby="confirm-more">
      <span className="q" id="confirm-q">
        This archives {what} for {company}.{" "}
        <span className="q-more" id="confirm-more">
          You can still find it in Apply's archive.{busy}
        </span>
      </span>
      <div className="acts">
        <button className="b b-plain" ref={keep} onClick={() => dispatch({ type: "today/cancelConfirm" })}>
          Keep the yes <kbd>Esc</kbd>
        </button>
        <button className="b b-yes" onClick={() => answer(c.jobId, c.verdict, true)}>
          {c.verdict === "no" ? "Archive and say no" : "Archive and do it later"}
        </button>
      </div>
    </div>
  );
}

function AnswerBar({ job, nudge }: { job: JobView; nudge: boolean }) {
  const { state } = useApp();
  const t = state.today;
  const { answer } = useTodayActions();
  const d = decisionOf(t, job.id);
  const op = lastOp(t);
  const who = job.company;
  const q = !d
    ? `Worth applying to ${who}?`
    : d.verdict === "yes"
      ? `You said yes to ${who}. Change it?`
      : d.verdict === "no"
        ? `You said no to ${who}. Change it?`
        : isCarried(t, job.id)
          ? `You put ${who} off on ${day(d.at.slice(0, 10))}. Answer now?`
          : `You put ${who} off for later. Answer now?`;
  // The footer is about the job just answered; say so when the bar is already on the next one (decision 3).
  const next = op && op.jobId !== job.id && !d;
  return (
    <div className="bar bar-today" role="group" aria-label={`Answer for ${who}`} data-nudge={nudge ? "1" : undefined}>
      <span className="q">
        {next && <span className="q-next">Next</span>}
        {q}
      </span>
      <div className="acts">
        <button className="b b-ghost" data-act="skip" aria-pressed={d?.verdict === "later"} onClick={() => answer(job.id, "later")}>
          <Icon name="skip" />
          Later <kbd>L</kbd>
        </button>
        <button className="b b-plain" data-act="no" aria-pressed={d?.verdict === "no"} onClick={() => answer(job.id, "no")}>
          <Icon name="x" />
          No <kbd>N</kbd>
        </button>
        <button className="b b-yes" data-act="yes" aria-pressed={d?.verdict === "yes"} onClick={() => answer(job.id, "yes")}>
          <Icon name="check" />
          Yes <kbd>Y</kbd>
        </button>
      </div>
    </div>
  );
}

export function Sheet() {
  const { state, dispatch } = useApp();
  const detail = selectDetail(state);
  const t = state.today;
  const job = detail === "job" ? jobOf(state.jobs, t.sel) : null;
  const ranking = rankingOf(state.jobs, job?.id);
  const { answer, undo } = useTodayActions();
  const noteRef = useRef<HTMLInputElement | null>(null);
  const readRef = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);

  useLearning();
  useHandoff();
  useReplay();
  const nudge = useNudge();

  const op = lastOp(t);
  const opVerdict = op ? decisionOf(t, op.jobId)?.verdict : undefined;
  const mode: FootMode = state.nav.flash ? "flash" : opVerdict ? (opVerdict === "later" ? "skip" : opVerdict) : detail === "job" ? "hint" : "none";
  const current = job ? decisionOf(t, job.id) : null;

  useBodyData({
    foot: t.confirm ? "none" : mode,
    noting: t.note ? "1" : "0",
    ans: current ? (current.verdict === "later" ? "skip" : current.verdict) : "",
    wild: ranking?.band === "wildcard" ? "1" : "0",
    more: more ? "1" : "0",
    nudge: nudge ? "1" : undefined,
    blocked: shownBlock(state) || undefined,
  });

  // A soft shadow on the dock says there's more of the job to read.
  useEffect(() => {
    const r = readRef.current;
    if (!r) {
      setMore(false);
      return;
    }
    r.scrollTop = 0;
    const check = () => setMore(r.scrollHeight - r.clientHeight - r.scrollTop > 4);
    check();
    r.addEventListener("scroll", check, { passive: true });
    addEventListener("resize", check);
    return () => {
      r.removeEventListener("scroll", check);
      removeEventListener("resize", check);
    };
  }, [job?.id]);

  // Enter, Save and clicking away keep the note; Escape drops the change.
  const dropping = useRef(false);
  useEffect(() => {
    dropping.current = false;
  }, [t.note]);
  const closeNote = (keep: boolean) => {
    if (!state.today.note || (dropping.current && keep)) {
      return;
    }
    const text = noteRef.current?.value;
    dispatch({ type: "today/note", open: false, text: keep ? text : undefined, at: new Date().toISOString() });
  };

  useScreenKeys((e, typing) => {
    if (t.confirm) {
      if (e.key === "Escape") {
        dispatch({ type: "today/cancelConfirm" });
        return true;
      }
      return false;
    }
    if (t.note) {
      if (e.key === "Escape") {
        e.preventDefault();
        dropping.current = true;
        dispatch({ type: "today/note", open: false });
        return true;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        closeNote(true);
        return true;
      }
      return typing;
    }
    if (typing) {
      return false;
    }
    const inRead = e.target instanceof Element && e.target.closest(".read, .learned");
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !inRead) {
      e.preventDefault();
      dispatch({ type: "today/move", step: e.key === "ArrowDown" ? 1 : -1 });
      return true;
    }
    if (e.repeat) {
      return false;
    }
    const key = e.key.toLowerCase();
    const verdict: VerdictKind | null = key === "y" ? "yes" : key === "n" ? "no" : key === "l" || key === "s" ? "later" : null;
    if (key === "j" || key === "k") {
      dispatch({ type: "today/move", step: key === "j" ? 1 : -1 });
    } else if (key === "u") {
      undo();
    } else if (key === "a") {
      if (op && opVerdict && opVerdict !== "later" && !state.nav.flash) {
        dispatch({ type: "today/note", open: true, jobId: op.jobId });
      }
    } else if (key in REASONS) {
      if (op && opVerdict === "no" && !state.nav.flash) {
        dispatch({ type: "today/tag", jobId: op.jobId, tag: key as ReasonKey, at: new Date().toISOString() });
      }
    } else if (verdict) {
      if (!job) {
        return false;
      }
      answer(job.id, verdict);
    } else if (key === "o") {
      if (!job) {
        return false;
      }
      window.open(job.url, "_blank", "noopener,noreferrer");
    } else {
      return false;
    }
    e.preventDefault();
    return true;
  });

  let main: ReactNode;
  let bar: ReactNode = null;
  if (job) {
    main = (
      <div className="read" tabIndex={0} aria-label="Job details" ref={readRef}>
        <Article job={job} />
      </div>
    );
    bar = t.confirm ? <ConfirmBar /> : <AnswerBar job={job} nudge={nudge} />;
  } else if (detail === "done") {
    main = <DoneScreen />;
    bar = t.confirm ? null : <DoneBar />;
  } else if (detail === "paused") {
    main = <PausedScreen />;
    bar = <PausedBar />;
  } else {
    main = <WaitScreen />;
  }

  return (
    <>
      <div className="panehead" />
      {main}
      <div className="dock">
        <div className="dock-in">
          {!t.confirm && <Foot mode={mode} noteRef={noteRef} closeNote={closeNote} />}
          {bar}
        </div>
      </div>
    </>
  );
}
