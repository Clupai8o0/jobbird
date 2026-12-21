// Admin: the operator console at #admin (a7 1029-1046, 3137-3315). Usage and money only, never a person's CV,
// answers or jobs. Decision 15 applied: widgets can go full screen but can't be dragged around, and there's no
// ranking of people by spend beyond the People usage table (the mockup's "Who costs the most" widget is gone).
// The shell renders the admin menu; this fills <main class="adminmain"> for state.nav.adminView.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DAYS, FIXED, USERS, WORK, usd } from "../../data/credits";
import type { LedgerRow, WorkAction, Widget } from "../../model/types";
import { useApp } from "../../store";
import { costBy, costOfRow, fixedCosts, leftFor, limitOf, overCap, realRows, usedBy, workRows } from "../../store/slices/credits";
import type { CreditsState } from "../../store/slices/credits";
import { Icon } from "../../ui/Icon";
import "./admin.css";

const KEYS = Object.keys(WORK) as WorkAction[];
const nameOf = (id: string) => USERS.find((u) => u.id === id)?.name ?? id;
const netCredits = (rows: LedgerRow[]) => workRows(rows).reduce((sum, r) => sum + r.credits, 0);
const totalCost = (rows: LedgerRow[]) => rows.reduce((sum, r) => sum + costOfRow(r), 0);
const signed = (n: number) => (n > 0 ? `-${n}` : `+${-n}`);

function adminFacts(s: CreditsState) {
  const log = realRows(s);
  const spent = totalCost(log);
  const apify = log.reduce((sum, r) => sum + r.apify, 0);
  const anthropic = log.reduce((sum, r) => sum + r.anthropic, 0);
  const daysIn = DAYS.length;
  const fixed = fixedCosts();
  const projected = (spent / daysIn) * 31;
  const apifyPerDay = apify / daysIn;
  const apifyDaysLeft = apifyPerDay ? (5 - apify) / apifyPerDay : 99;
  const perCredit = spent / Math.max(netCredits(log), 1);
  const worst = s.users.reduce((sum, u) => sum + limitOf(s, u.id), 0) * perCredit + fixed;
  return { spent, apify, anthropic, daysIn, fixed, projected, apifyDaysLeft, perCredit, worst, credits: netCredits(log) };
}

function apifyDate(daysLeft: number) {
  const day = 4 + Math.max(0, Math.floor(daysLeft));
  return day <= 30 ? `${day} Nov` : "after this cycle";
}

interface DayRow {
  day: string;
  parts: Record<WorkAction, number>;
  total: number;
}

function byDay(s: CreditsState): DayRow[] {
  return DAYS.map((day) => {
    const rows = s.ledger.filter((r) => r.day === day && !r.kind);
    const parts = Object.fromEntries(KEYS.map((k) => [k, rows.filter((r) => r.action === k).reduce((sum, r) => sum + costOfRow(r), 0)])) as Record<WorkAction, number>;
    return { day, parts, total: KEYS.reduce((sum, k) => sum + parts[k], 0) };
  });
}

export function Main() {
  const { state } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const view = state.nav.adminView;
  // A new page starts at the top (a7 3750).
  useEffect(() => {
    ref.current?.closest(".adminmain")?.scrollTo(0, 0);
  }, [view]);
  return (
    <div ref={ref} className="a-page">
      {view === "overview" ? <Overview /> : view === "users" ? <Users /> : view === "rules" ? <Rules /> : <Log />}
    </div>
  );
}

// ---------- Overview ----------

const WIDGETS: Widget[] = ["chart", "services", "requests"];
const TITLES: Record<Widget, string> = { chart: "Spend per day", services: "Where the money goes", requests: "Asking for more credits" };

function Overview() {
  const { state, dispatch } = useApp();
  const s = state.credits;
  const f = adminFacts(s);
  const wmax = state.layout.wmax && WIDGETS.includes(state.layout.wmax) ? state.layout.wmax : null;
  const order = state.layout.widgets.filter((w) => WIDGETS.includes(w));

  const body = (id: Widget) => {
    if (id === "chart") {
      return <SpendChart full={wmax === "chart"} />;
    }
    if (id === "services") {
      return (
        <table className="t">
          <thead>
            <tr>
              <th>Bill</th>
              <th className="r">This cycle</th>
              <th>Limit</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Apify (job and people data)</td>
              <td className="r">{usd(f.apify)}</td>
              <td>$5 free credit, then runs stop</td>
            </tr>
            <tr>
              <td>Anthropic (ranking, CVs, answers)</td>
              <td className="r">{usd(f.anthropic)}</td>
              <td>None set</td>
            </tr>
            {FIXED.map((x) => (
              <tr key={x.name}>
                <td>{x.name}</td>
                <td className="r">{usd(x.usd)}</td>
                <td>Fixed</td>
              </tr>
            ))}
            <tr className="sum">
              <td>Total so far</td>
              <td className="r">{usd(f.spent + f.fixed)}</td>
              <td>Cap {usd(s.cap)}</td>
            </tr>
          </tbody>
        </table>
      );
    }
    return s.requests.length ? (
      <div className="reqs">
        {s.requests.map((r) => (
          <div className="req" key={r.user}>
            <div>
              <b>{nameOf(r.user)}</b> wants {r.amount} more{r.day ? ` (asked ${r.day})` : ""}. {r.why} About {usd(r.amount * f.perCredit)} of cost.
            </div>
            <div className="acts">
              <button className="s" onClick={() => dispatch({ type: "admin/request", user: r.user, approve: false })}>
                Decline
              </button>
              <button className="s s-main" onClick={() => dispatch({ type: "admin/request", user: r.user, approve: true })}>
                Give {r.amount}
              </button>
            </div>
          </div>
        ))}
      </div>
    ) : (
      <p className="dimline">Nobody is waiting.</p>
    );
  };

  return (
    <>
      <div className="a-head">
        <h2 className="jt">{usd(f.spent + f.fixed)} spent this cycle</h2>
        <p>
          {usd(f.spent)} usage plus {usd(f.fixed)} fixed bills. 15 Oct to 14 Nov, day {f.daysIn} of 31. Sample people, real unit costs.
        </p>
      </div>
      <dl className="stats">
        <div>
          <dt>Usage so far</dt>
          <dd>{usd(f.spent)}</dd>
        </div>
        <div>
          <dt>Fixed bills</dt>
          <dd>{usd(f.fixed)}</dd>
        </div>
        <div>
          <dt>Heading for, if Apify lasts</dt>
          <dd>{usd(f.projected + f.fixed)}</dd>
        </div>
        <div>
          <dt>Usage cost per credit</dt>
          <dd>{usd(f.perCredit)}</dd>
        </div>
        <div>
          <dt>Credits used</dt>
          <dd>{f.credits.toLocaleString("en-AU")}</dd>
        </div>
      </dl>
      {f.apifyDaysLeft < 30 && (
        <p className="alert" role="status">
          <Icon name="warn" />
          <span>
            <b>Heads up.</b> At this rate Apify's $5 free credit runs out around <b>{apifyDate(f.apifyDaysLeft)}</b>, and job searches stop for everyone. Its next plan is $19 a month.
          </span>
        </p>
      )}
      {(s.stopAll || overCap(s)) && (
        <p className="alert" role="status">
          <Icon name="warn" />
          <span>
            <b>Paid work is stopped.</b> {s.stopAll ? "You stopped it in Credit rules." : "Spending reached the cap."} People can still sort jobs.
          </span>
        </p>
      )}
      <div className={wmax ? "widgets has-full" : "widgets"}>
        {order.map((id) => (
          <WidgetCard key={id} id={id} full={wmax === id}>
            {body(id)}
          </WidgetCard>
        ))}
      </div>
    </>
  );
}

function WidgetCard({ id, full, children }: { id: Widget; full: boolean; children: React.ReactNode }) {
  const { dispatch } = useApp();
  const btn = useRef<HTMLButtonElement>(null);
  const title = TITLES[id] ?? id;
  const first = useRef(true);
  // Keep focus on the button that toggled full screen (a7 3752).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    btn.current?.focus();
  }, [full]);
  return (
    <section className={full ? "widget full" : "widget"} data-widget={id} aria-label={title} role={full ? "dialog" : undefined} aria-modal={full || undefined}>
      <header>
        <h3>{title}</h3>
        <div className="panetools">
          <button
            ref={btn}
            className="pt"
            onClick={() => dispatch({ type: "layout/maxWidget", widget: full ? null : id })}
            aria-label={`${full ? "Leave full screen" : "Full screen"}: ${title}`}
            title={full ? "Leave full screen (Esc)" : "Full screen"}
          >
            <Icon name={full ? "min" : "max"} />
          </button>
        </div>
      </header>
      <div className="w-body">{children}</div>
    </section>
  );
}

// Spend per day, stacked by kind of work. Thin bars with a 2px gap, a rounded top, recessive axis, a tooltip on
// hover and on keyboard focus (left and right arrows), and a table view with every value.
function SpendChart({ full }: { full: boolean }) {
  const { state, dispatch } = useApp();
  const data = byDay(state.credits);
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 220 });
  const [at, setAt] = useState<{ i: number; x: number; y: number } | null>(null);
  const table = state.admin.tableOpen;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) {
      return;
    }
    const measure = () => setSize({ w: Math.max(el.clientWidth, 320), h: full ? Math.max(el.clientHeight, 300) : 220 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [full, table]);

  const legend = (
    <div className="legendrow">
      {KEYS.map((k) => (
        <span key={k}>
          <i style={{ background: WORK[k].color }} />
          {WORK[k].name}
        </span>
      ))}
      <button className="s s-tiny" onClick={() => dispatch({ type: "admin/table", open: !table })} aria-pressed={table}>
        {table ? "Show chart" : "Show table"}
      </button>
    </div>
  );

  if (table) {
    return (
      <>
        {legend}
        <div className="tablewrap">
          <table className="t">
            <caption className="sr">Spend per day by kind of work</caption>
            <thead>
              <tr>
                <th>Day</th>
                {KEYS.map((k) => (
                  <th key={k} className="r">
                    {WORK[k].name}
                  </th>
                ))}
                <th className="r">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.day}>
                  <td>{d.day}</td>
                  {KEYS.map((k) => (
                    <td key={k} className="r">
                      {usd(d.parts[k])}
                    </td>
                  ))}
                  <td className="r">{usd(d.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  const { w, h } = size;
  const pad = { l: 42, r: 4, t: 10, b: 24 };
  const top = Math.max(0.5, Math.ceil(Math.max(...data.map((d) => d.total)) * 2) / 2);
  const ticks = [0, top / 2, top];
  const y = (v: number) => h - pad.b - (v / top) * (h - pad.t - pad.b);
  const band = (w - pad.l - pad.r) / data.length;
  const bw = Math.min(24, band - 4);
  const barX = (i: number) => pad.l + i * band + (band - bw) / 2;

  // The tooltip for keyboard focus sits above the bar it describes.
  const showFor = (i: number) => {
    const r = host.current?.getBoundingClientRect();
    if (r) {
      setAt({ i, x: r.left + barX(i) + bw + 6, y: r.top + y(data[i].total) - 10 });
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    e.preventDefault();
    const cur = at?.i ?? (e.key === "ArrowLeft" ? data.length : -1);
    const next = e.key === "Home" ? 0 : e.key === "End" ? data.length - 1 : Math.max(0, Math.min(data.length - 1, cur + (e.key === "ArrowRight" ? 1 : -1)));
    showFor(next);
  };

  const d = at ? data[at.i] : null;
  return (
    <>
      {legend}
      <div
        className="chart"
        ref={host}
        tabIndex={0}
        role="group"
        aria-label="Spend per day, split by kind of work. Use the left and right arrow keys to read each day. The table view has every value."
        onKeyDown={onKey}
        onBlur={() => setAt(null)}
        onPointerLeave={() => setAt(null)}
        style={full ? { flex: 1 } : undefined}
      >
        <svg width={w} height={h} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
              <text className="tick" x={pad.l - 8} y={y(t) + 4} textAnchor="end">
                ${t.toFixed(2)}
              </text>
            </g>
          ))}
          {data.map((row, i) => {
            const x = barX(i);
            const keys = KEYS.filter((k) => row.parts[k] > 0);
            let base = 0;
            const dimmed = at !== null && at.i !== i;
            return (
              <g key={row.day} className={dimmed ? "bar-g is-dim" : "bar-g"}>
                {keys.map((k, idx) => {
                  const y1 = y(base + row.parts[k]);
                  const y0 = y(base);
                  const height = Math.max(y0 - y1 - (idx ? 2 : 0), 1);
                  const r = idx === keys.length - 1 ? Math.min(4, height) : 0;
                  base += row.parts[k];
                  return <path key={k} fill={WORK[k].color} d={`M${x},${y1 + height} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y1 + height} Z`} />;
                })}
                {(i % 5 === 0 || i === data.length - 1) && (
                  <text className="tick" x={x + bw / 2} y={h - 6} textAnchor="middle">
                    {row.day}
                  </text>
                )}
                <rect
                  x={pad.l + i * band}
                  y={pad.t}
                  width={band}
                  height={h - pad.t - pad.b}
                  fill="transparent"
                  onPointerMove={(e) => setAt({ i, x: e.clientX + 14, y: e.clientY + 14 })}
                />
              </g>
            );
          })}
        </svg>
      </div>
      {d && at && (
        <div className="tip" role="status" style={{ left: Math.min(at.x, innerWidth - 240), top: Math.min(at.y, innerHeight - 130) }}>
          <b>
            {d.day}: {usd(d.total)}
          </b>
          {KEYS.map((k) => (
            <span key={k}>
              <i className="tip-key" style={{ background: WORK[k].color }} />
              {WORK[k].name} {usd(d.parts[k])}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

// ---------- People (usage only) ----------

function Users() {
  const { state, dispatch } = useApp();
  const s = state.credits;
  const perCredit = adminFacts(s).perCredit;
  return (
    <>
      <div className="a-head">
        <h2 className="jt">People</h2>
        <p>
          {s.users.length} people, about {usd(perCredit)} of usage cost per credit. You see usage only, never anyone's CV, answers or job list.
        </p>
      </div>
      <table className="t t-big">
        <thead>
          <tr>
            <th>Person</th>
            <th className="r">Credits left</th>
            <th>Used</th>
            <th className="r">Cost</th>
            <th className="r">Per credit</th>
            <th>Status</th>
            <th>
              <span className="sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {s.users.map((u) => {
            const used = usedBy(s, u.id);
            const limit = limitOf(s, u.id);
            const paused = u.status === "paused";
            const c = costBy(s, u.id);
            return (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                </td>
                <td className="r">
                  {leftFor(s, u.id)} of {limit}
                </td>
                <td>
                  <span className="usebar" role="img" aria-label={`${used} of ${limit} used`}>
                    <i style={{ width: `${Math.min(100, (Math.max(0, used) / Math.max(limit, 1)) * 100)}%` }} />
                  </span>
                </td>
                <td className="r">{usd(c)}</td>
                <td className="r">{usd(c / Math.max(used, 1))}</td>
                <td>{paused ? "Paused" : "Active"}</td>
                <td className="r nowrap">
                  <button className="s" onClick={() => dispatch({ type: "admin/grant", user: u.id, credits: 25 })} aria-label={`Give ${u.name} 25 credits`}>
                    Give 25
                  </button>{" "}
                  <button className="s" onClick={() => dispatch({ type: "admin/userStatus", user: u.id, status: paused ? "active" : "paused" })} aria-label={`${paused ? "Resume" : "Pause"} ${u.name}`}>
                    {paused ? "Resume" : "Pause"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

// ---------- Credit rules ----------

// A number box that commits whole, non-negative numbers as they're typed and ignores a blank box.
function NumberBox({ value, onValue, label, max }: { value: number; onValue: (n: number) => void; label?: string; max: number }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) {
      ref.current.value = String(value);
    }
  }, [value]);
  return (
    <input
      ref={ref}
      className="num"
      type="number"
      min={0}
      max={max}
      defaultValue={value}
      aria-label={label}
      onBlur={(e) => {
        if (e.target.value === "") {
          e.target.value = String(value);
        }
      }}
      onChange={(e) => {
        if (e.target.value !== "") {
          const n = Math.max(0, Math.min(max, Math.round(+e.target.value || 0)));
          if (n !== value) {
            onValue(n);
          }
        }
      }}
    />
  );
}

function Rules() {
  const { state, dispatch } = useApp();
  const s = state.credits;
  const f = adminFacts(s);
  const typical = (a: WorkAction) => {
    const rows = realRows(s).filter((r) => r.action === a && r.credits > 0 && !r.kind);
    return totalCost(rows) / Math.max(rows.length, 1);
  };
  const over = f.worst > s.cap;
  return (
    <>
      <div className="a-head">
        <h2 className="jt">Credit rules</h2>
        <p>Price changes apply to new work straight away. Past charges stay as they were.</p>
      </div>
      <h3 className="a-h3">What each thing costs people</h3>
      <table className="t t-big">
        <thead>
          <tr>
            <th>Work</th>
            <th>Credits</th>
            <th className="r">What it costs you</th>
            <th className="r">Per credit</th>
          </tr>
        </thead>
        <tbody>
          {KEYS.map((k) => {
            const t = typical(k) || WORK[k].est || 0;
            return (
              <tr key={k}>
                <td>{WORK[k].name}</td>
                <td>
                  <NumberBox value={s.rules[k]} max={50} label={`Credits for ${WORK[k].name}`} onValue={(n) => dispatch({ type: "admin/rule", action: k, credits: n })} />
                </td>
                <td className="r">{usd(t)}</td>
                <td className="r">{usd(t / Math.max(s.rules[k], 1))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="rulenote">Costs are this cycle's average. A search can reach $0.31 if every title returns its full list. Filling also uses browser time, which is on the fixed plan.</p>
      <h3 className="a-h3">Limits</h3>
      <div className="limits">
        <label>
          Credits per person each month <NumberBox value={s.allowance} max={5000} onValue={(n) => dispatch({ type: "admin/allowance", credits: n })} />
        </label>
        <label>
          Monthly spending cap, US$ <NumberBox value={s.cap} max={5000} onValue={(n) => dispatch({ type: "admin/cap", usd: n })} />
        </label>
      </div>
      <p className="rulenote">A new monthly amount starts at the next refill. This month's credits are already in everyone's log.</p>
      <p className={over ? "worst is-over" : "worst"} aria-live="polite">
        If all {s.users.length} people use every credit, the month costs about <b>{usd(f.worst)}</b> including fixed bills.{" "}
        {over ? "That's over your cap, so runs would stop before the month ends." : "That's inside your cap."}
      </p>
      <h3 className="a-h3">Stop everything</h3>
      <p className="stopline">
        <span>
          {s.stopAll
            ? "All paid work is stopped. People can still sort jobs."
            : overCap(s)
              ? "Spending has reached your cap, so paid work is stopped. Raise the cap to start it again."
              : "Stops new searches, CVs, people lookups and form filling for everyone. Work already running or waiting finishes."}
        </span>
        <button className={s.stopAll ? "s s-main" : "s"} onClick={() => dispatch({ type: "admin/stopAll", on: !s.stopAll })} aria-pressed={s.stopAll}>
          {s.stopAll ? "Start paid work again" : "Stop all paid work"}
        </button>
      </p>
    </>
  );
}

// ---------- Cost log ----------

function workName(r: LedgerRow) {
  if (r.kind === "refill") {
    return "Monthly credits";
  }
  if (r.kind === "grant") {
    return "Extra credits";
  }
  return r.credits < 0 ? "Refund" : WORK[r.action].name;
}

function Log() {
  const { state, dispatch } = useApp();
  const s = state.credits;
  const { logUser, logAction } = state.admin;
  const rows = realRows(s).filter((r) => (!logUser || r.user === logUser) && (!logAction || (r.action === logAction && !r.kind)));
  const shown = rows.slice(-60).reverse();
  return (
    <>
      <div className="a-head">
        <h2 className="jt">Cost log</h2>
        <p>
          Every charge, refund and credit given. {rows.length} rows, {usd(totalCost(rows))}, {netCredits(rows).toLocaleString("en-AU")} credits used. Costs are estimates until the bills arrive.
        </p>
      </div>
      <div className="filters">
        <label>
          Person
          <select value={logUser} onChange={(e) => dispatch({ type: "admin/logFilter", user: e.target.value })}>
            <option value="">Everyone</option>
            {s.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Work
          <select value={logAction} onChange={(e) => dispatch({ type: "admin/logFilter", action: e.target.value })}>
            <option value="">All work</option>
            {KEYS.map((k) => (
              <option key={k} value={k}>
                {WORK[k].name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="dimline">No rows match.</p>
      ) : (
        <table className="t t-big">
          <thead>
            <tr>
              <th>Day</th>
              <th>Person</th>
              <th>Work</th>
              <th className="r">Credits</th>
              <th className="r">Apify</th>
              <th className="r">Anthropic</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{r.day}</td>
                <td>{nameOf(r.user)}</td>
                <td>{workName(r)}</td>
                <td className="r">{signed(r.credits)}</td>
                <td className="r">{usd(r.apify)}</td>
                <td className="r">{usd(r.anthropic)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > shown.length && <p className="dimline">Showing the latest {shown.length}.</p>}
    </>
  );
}
