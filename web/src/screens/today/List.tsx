// Today's list pane: the head (count, "by fit"), the question when the answers back it, the rows best fit first,
// the jobs from earlier, and the quiet lines under them (last run, saved jobs without a CV).
import { useEffect } from "react";
import { useApp } from "../../store";
import { useRails } from "../../shell/useRails";
import { FIT_SHORT, jobOf, rankingOf } from "../../store/slices/jobs";
import { allArrived, decisionOf, isCarried, listed, openCount } from "../../store/slices/today";
import { Icon } from "../../ui/Icon";
import { Logo } from "../../ui/Logo";
import { useQuestion } from "../learned/question";
import { NoCvLink } from "./NoCvLink";
import "./today.css";

const ICON = { yes: "check", no: "x", later: "skip", open: "ring" } as const;

export function ListHead() {
  const { state } = useApp();
  const t = state.today;
  const open = openCount(t);
  const count = !allArrived(t) ? (t.runBlocked ? "No search yet" : "Picking now") : open ? `${open} left` : "All done";
  return (
    <>
      <h2>Today</h2>
      <span>{count}</span>
      {listed(t).length > 0 && <span className="mlabel">by fit</span>}
    </>
  );
}

// "7:04" from an ISO time.
const clock = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  const h = d.getHours() % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, "0")}${d.getHours() >= 12 ? " pm" : ""}`;
};

function AskCard() {
  const { dispatch } = useApp();
  const q = useQuestion();
  if (!q) {
    return null;
  }
  const say = (stop: boolean) => {
    q.answer(stop);
    const what = q.group.plural[0].toUpperCase() + q.group.plural.slice(1);
    dispatch({ type: "nav/flash", text: stop ? `Done. ${what} won't show up from tomorrow's run. You can undo it in Learned.` : `Okay. ${what} will keep showing up.` });
  };
  return (
    <div className="askcard" role="group" aria-labelledby="askcard-q">
      <p className="askcard-q" id="askcard-q">
        {q.title}
      </p>
      <p className="askcard-ev">{q.line}</p>
      <div className="askcard-acts">
        <button className="s" onClick={() => say(true)}>
          Yes, stop
        </button>
        <button className="s" onClick={() => say(false)}>
          No, keep
        </button>
      </div>
    </div>
  );
}

export function List() {
  const { state, dispatch } = useApp();
  const t = state.today;
  const listMin = useRails().listMin;
  const rows = listed(t);
  const sel = t.sel;

  // Keep the open row in view as j/k move through the list.
  useEffect(() => {
    document.querySelector(".listpane .row.is-sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  return (
    <>
      {!listMin && <AskCard />}
      {rows.length === 0 && <p className="emptyline">Jobs land here as they're picked.</p>}
      <div className="rows-in" data-list="today">
        {rows.map((id) => {
          const j = jobOf(state.jobs, id);
          if (!j) {
            return null;
          }
          const d = decisionOf(t, id);
          const icon = ICON[d?.verdict ?? "open"];
          const band = rankingOf(state.jobs, id)?.band;
          const earlier = isCarried(t, id);
          const now = sel === id;
          return (
            <button
              key={id}
              type="button"
              className={now ? "row is-sel" : "row"}
              data-st={icon}
              data-earlier={earlier ? "1" : undefined}
              aria-current={now ? "true" : undefined}
              title={listMin ? `${j.main}, ${j.company}` : undefined}
              onClick={() => dispatch({ type: "today/select", jobId: id })}
            >
              <Logo name={j.company} src={j.logo} />
              <span className="st">
                <Icon name={icon} />
              </span>
              <span className="tx">
                <b>{j.main}</b>
                <small>
                  {j.company}, {j.city}
                </small>
                {earlier && <em className="earlier">From earlier</em>}
              </span>
              <span className="sc" data-band={band}>
                {band ? FIT_SHORT[band] : ""}
              </span>
            </button>
          );
        })}
      </div>
      {!listMin && allArrived(t) && (
        <div className="listfoot">
          {t.lastRun && (
            <p>
              Last run {clock(t.lastRun.at)}, {t.lastRun.count} {t.lastRun.count === 1 ? "job" : "jobs"}
            </p>
          )}
          <NoCvLink className="listfoot-link" />
        </div>
      )}
    </>
  );
}
