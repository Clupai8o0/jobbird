// The Ad tab: the job as fetched, with the fit band and why it suits (a7 lines 895-915).
import { BAND_LABEL, jobFacts } from "../../data/jobs";
import type { JobView } from "../../model/types";
import { useApp } from "../../store";
import { rankingOf } from "../../store/slices/jobs";
import { Icon } from "../../ui/Icon";
import { Logo } from "../../ui/Logo";
import { adParas } from "./parts";

export function AdTab({ job, appId }: { job: JobView; appId?: string }) {
  const { state, dispatch } = useApp();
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
            </span>
            {ranking && <span className="pill">{BAND_LABEL[ranking.band]}</span>}
            <a className="s" href={job.url} target="_blank" rel="noopener noreferrer" onClick={() => appId && dispatch({ type: "apply/opened", id: appId })}>
              <Icon name="open" />
              Open on LinkedIn <kbd>O</kbd>
            </a>
          </p>
        </div>
        <Logo name={job.company} src={job.logo} large />
      </div>
      {ranking?.band === "wildcard" && <p className="wild">Wildcard: outside what you usually pick.</p>}
      {ranking && (
        <div className="why">
          <h3>Why it suits you</h3>
          <p>{ranking.reason}</p>
        </div>
      )}
      <p className="facts">{jobFacts(job)}</p>
      <div className="ad">
        <h3>The job ad</h3>
        <div className="desc">
          {adParas(job.desc).map((p, i) => (
            <p key={i} className={p.h ? "h" : undefined}>
              {p.t}
            </p>
          ))}
        </div>
      </div>
    </article>
  );
}
