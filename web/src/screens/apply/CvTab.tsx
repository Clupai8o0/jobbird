// The CV tab: the tailored CV with "What changed", a "Show sources" toggle that puts the source line under every
// changed line, the truth-check stopped state, and "Use my own CV". Hard rule: every line comes from the CV or a fact.
import { Fragment, useRef } from "react";
import { STOPPED_LINE, cvChanges, cvFor, type CvLine } from "../../data/apply";
import type { Application, Fact, JobView } from "../../model/types";
import { useApp } from "../../store";
import { stageOf } from "../../store/slices/apply";

// Pick a file for "Use my own CV". The mock only keeps its name; the real app uploads it.
export function OwnCvButton({ app, label = "Use my own CV" }: { app: Application; label?: string }) {
  const { dispatch } = useApp();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="s" onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept=".pdf,.doc,.docx"
        hidden
        aria-label="Choose your own CV file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            dispatch({ type: "apply/ownCv", id: app.id, file: file.name });
          }
          e.target.value = "";
        }}
      />
    </>
  );
}

// Only lines cvFor() kept reach here, so a fact line's fact exists.
function SourceLine({ line, facts }: { line: CvLine; facts: Fact[] }) {
  if (line.from.kind === "cv") {
    return <p className="p-src">From your CV: “{line.from.line}”</p>;
  }
  const text = line.from.fact;
  const fact = facts.find((f) => f.text === text);
  if (!fact) {
    return null;
  }
  return (
    <p className="p-src">
      From your facts, added {fact.addedAt}: “{fact.text}”
    </p>
  );
}

export function CvTab({ app, job }: { app: Application; job: JobView }) {
  const { state, dispatch } = useApp();
  const { account, profile } = state.account;
  const st = stageOf(app);
  const sources = state.apply.sources;
  // Archived (until Restore) or applied: the CV stays as it was.
  const locked = app.status === "archived" || st === "applied";

  if (app.ownCv) {
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">Using your own CV.</h2>
          <p>
            {app.ownCv}. jobbird attaches it as it is: nothing reworded, so there's nothing to truth check.
            {app.cv ? " Your tailored CV is kept." : ""}
          </p>
          {!locked && (
            <div className="ap-tools">
              <button className="s" onClick={() => dispatch({ type: "apply/ownCv", id: app.id, file: null })}>
                {app.cv ? "Use the tailored CV instead" : "Stop using this file"}
              </button>
              <OwnCvButton app={app} label="Pick another file" />
            </div>
          )}
        </div>
      </div>
    );
  }
  if (st === "no-cv") {
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">No CV for this job yet.</h2>
          <p>jobbird rewords your own CV for {job.company}. It reorders and trims, and never adds a fact. Or send your own file as it is.</p>
          {!locked && (
            <div className="ap-tools">
              <OwnCvButton app={app} />
            </div>
          )}
        </div>
      </div>
    );
  }
  if (st === "drafting-cv") {
    return (
      <div className="article">
        <div className="paper is-loading" role="img" aria-label="Making the CV">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    );
  }
  if (st === "cv-stopped") {
    return (
      <div className="article">
        <div className="empty">
          <h2 className="jt">The truth check stopped this CV.</h2>
          <p>A line said something your CV doesn't back, so jobbird threw it away. Your credits came back.</p>
        </div>
        <div className="ap-stopped">
          <h3>The line it stopped (sample)</h3>
          <p className="ap-stopped-line">“{STOPPED_LINE.text}”</p>
          <p className="ap-stopped-why">{STOPPED_LINE.why}</p>
        </div>
        <p className="legend">
          If it's true, add it to your facts first, then try again. {!locked && <OwnCvButton app={app} />}
        </p>
      </div>
    );
  }

  const sample = profile.cvs[profile.cvs.length - 1]?.sample ?? true;
  // A live draft shows only facts that still back it. An applied or archived CV shows the facts it was frozen with,
  // so a fact removed or changed later never changes a CV that was already sent.
  const cv = cvFor(app.cv?.facts ?? [], locked && app.frozenFacts ? app.frozenFacts : profile.facts);
  const head = locked && app.frozenHeader ? app.frozenHeader : account;
  return (
    <div className="article">
      <div className="changes">
        <h3>What changed for {job.company} (sample)</h3>
        <ul>
          {cvChanges(cv.facts.length).map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
      <div className="ap-tools ap-cvtools">
        <button className="s" aria-pressed={sources} onClick={() => dispatch({ type: "apply/sources", on: !sources })}>
          {sources ? "Hide sources" : "Show sources"}
        </button>
        {!locked && <OwnCvButton app={app} />}
      </div>
      <div className={`paper${sources ? " show-src" : ""}`}>
        <h3 className="p-name">{head.name}</h3>
        <p className="p-sub">{[head.email, head.phone].filter(Boolean).join(" · ")}</p>
        {cv.sections.map((sec) => (
          <Fragment key={sec.title}>
            <h4>{sec.title}</h4>
            {sec.lines.map((l) => (
              <div className="p-line" key={l.text}>
                <p className="p-item">
                  {l.head && <b>{l.head}</b>} {l.changed ? <mark>{l.text}</mark> : l.text}
                </p>
                {sources && l.changed && <SourceLine line={l} facts={cv.facts} />}
              </div>
            ))}
          </Fragment>
        ))}
      </div>
      <p className="legend">
        <mark>Highlighted</mark> lines were reworded for this job. {sources ? "Under each one is the line it came from. " : ""}
        {sample ? "Sample person, sample CV." : "Demo: this mockup cannot read your file, so this text is a sample CV. The real app uses only yours."}
      </p>
    </div>
  );
}
