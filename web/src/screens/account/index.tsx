// Account: profile, CV and facts, search and apply, data and privacy (a7 876-881, 4205-4600).
// Text fields save when you leave them. Changes that reach drafts say so: "Updated in 3 drafts; 1 answer you typed
// was kept." (never a silent overwrite). Removing or changing a fact a draft used flags those drafts.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useBackend } from "../../backend";
import { LEVELS, PLACES, TITLES } from "../../data/account";
import { ME, REFILL, TODAY, credits } from "../../data/credits";
import type { Account, AccountTab, Fact } from "../../model/types";
import { useApp } from "../../store";
import { currentCv, draftsUsingFact, nextCvId, nextFactId } from "../../store/slices/account";
import { looksLikeEmail } from "../../store/slices/auth";
import { leftFor } from "../../store/slices/credits";
import { toggleFullScreen } from "../../shell/commands";
import { Picks } from "../../ui/Picks";
import "./account.css";

const TABS: { tab: AccountTab; label: string }[] = [
  { tab: "profile", label: "Profile" },
  { tab: "cv", label: "CV and facts" },
  { tab: "search", label: "Search and apply" },
  { tab: "privacy", label: "Data and privacy" },
];

type TextKey = "name" | "email" | "phone" | "start";

export function Sheet() {
  const { state, dispatch } = useApp();
  const tab = state.account.tab;
  const read = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);

  const open = (t: AccountTab) => {
    dispatch({ type: "account/tab", tab: t });
    read.current?.scrollTo({ top: 0 });
  };

  // Left and right move between tabs, Home and End jump to the ends (the usual tab list keys).
  const onTabKey = (e: ReactKeyboardEvent) => {
    const at = TABS.findIndex((t) => t.tab === tab);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (to === null) {
      return;
    }
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length].tab;
    open(next);
    tabs.current?.querySelector<HTMLElement>(`[data-ac="${next}"]`)?.focus();
  };

  return (
    <>
      <div className="panehead">
        <div className="tabs" role="tablist" aria-label="Account" ref={tabs} onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.tab}
              className={t.tab === tab ? "tab now" : "tab"}
              role="tab"
              id={`ac-tab-${t.tab}`}
              data-ac={t.tab}
              aria-selected={t.tab === tab}
              aria-controls="ac-panel"
              tabIndex={t.tab === tab ? 0 : -1}
              onClick={() => open(t.tab)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="learned account-read" tabIndex={0} role="tabpanel" id="ac-panel" aria-labelledby={`ac-tab-${tab}`} ref={read}>
        <div className="credits-in">
          {tab === "profile" && <ProfileTab />}
          {tab === "cv" && <CvTab />}
          {tab === "search" && <SearchTab />}
          {tab === "privacy" && <PrivacyTab />}
        </div>
      </div>
      <div className="dock">
        <div className="dock-in">
          <AccountBar />
        </div>
      </div>
    </>
  );
}

// ---------- Shared rows ----------

// Save a text field when it's left (or on Enter). A refused value goes back to the saved one, with the reason.
function useSaveText() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const a = state.account.account;
  return (k: TextKey, input: HTMLInputElement) => {
    const value = input.value.trim();
    const refuse = (text: string) => {
      input.value = a[k];
      dispatch({ type: "account/note", text });
    };
    if ((k === "name" || k === "email") && !value) {
      refuse(k === "name" ? "Your name can't be empty." : "Your email can't be empty.");
      return;
    }
    if (k === "email" && !looksLikeEmail(value)) {
      refuse("That email doesn't look right, so it wasn't changed.");
      return;
    }
    if (value === a[k]) {
      input.value = value;
      return;
    }
    const patch: Partial<Account> = { [k]: value };
    backend.saveAccount(patch).catch(() => {});
    dispatch({ type: "account/patch", patch, extra: k === "email" ? `We sent a link to ${value} to confirm it.` : undefined });
  };
}

function TextRow({ k, label, type = "text", autoComplete, placeholder }: { k: TextKey; label: string; type?: string; autoComplete?: string; placeholder?: string }) {
  const { state } = useApp();
  const save = useSaveText();
  const value = state.account.account[k];
  const input = useRef<HTMLInputElement>(null);
  // Not keyed by the value: a remount on save would drop the focus. A change from elsewhere is copied in instead.
  useEffect(() => {
    if (input.current && input.current.value.trim() !== value) {
      input.current.value = value;
    }
  }, [value]);
  return (
    <label className="field ac-in">
      <span className="f-q">{label}</span>
      <input
        ref={input}
        className="note"
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        defaultValue={value}
        onBlur={(e) => save(k, e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            save(k, e.currentTarget);
          }
        }}
      />
    </label>
  );
}

type FlagKey = "mailDaily" | "mailRefill" | "watchMail";

function ToggleRow({ k, title, sub }: { k: FlagKey; title: string; sub: string }) {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  return (
    <label className="ac-toggle">
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      <input
        type="checkbox"
        checked={state.account.account[k]}
        onChange={(e) => {
          const patch = { [k]: e.currentTarget.checked };
          backend.saveAccount(patch).catch(() => {});
          dispatch({ type: "account/patch", patch, note: "Saved." });
        }}
      />
    </label>
  );
}

function RightsRow() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  return (
    <label className="field ac-in">
      <span className="f-q">Do you have the right to work in Australia?</span>
      <select
        className="note"
        value={state.account.account.rights}
        onChange={(e) => {
          const patch = { rights: e.currentTarget.value as Account["rights"] };
          backend.saveAccount(patch).catch(() => {});
          dispatch({ type: "account/patch", patch });
        }}
      >
        <option value="">Ask me on each form</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </label>
  );
}

// ---------- Profile ----------

function ProfileTab() {
  const { state, dispatch } = useApp();
  const a = state.account.account;
  const c = state.credits;
  const admin = () => dispatch({ type: "nav/role", role: "admin" });
  return (
    <>
      <h2 className="jt">Profile</h2>
      <div className="fields">
        <TextRow k="name" label="Full name" autoComplete="name" />
        <TextRow k="email" label="Email" type="email" autoComplete="email" />
        <TextRow k="phone" label="Mobile" autoComplete="tel" />
        <div className="field">
          <div className="f-q">How you sign in</div>
          <div className="f-a">{a.method === "Email" ? "Email link" : a.method}</div>
        </div>
        <div className="field">
          <div className="f-q">Plan</div>
          <div className="f-a">Free, {c.allowance} credits a month</div>
          <div className="f-src">
            {leftFor(c, ME)} left, back to {c.allowance} on {REFILL}.
          </div>
          <button className="s f-btn" onClick={() => dispatch({ type: "nav/view", view: "credits" })}>
            See credits
          </button>
        </div>
      </div>
      <h3 className="ac-h">Emails</h3>
      <div className="fields">
        <ToggleRow k="mailDaily" title="Today's jobs" sub="Each morning once the search finishes." />
        <ToggleRow k="mailRefill" title="Credits" sub="When you're running low, and when they refill." />
      </div>
      <h3 className="ac-h">This computer</h3>
      <div className="ac-row">
        <button className="s" onClick={() => dispatch({ type: "layout/resetWidths" })}>
          Reset column widths
        </button>
        <button className="s" onClick={toggleFullScreen}>
          Full screen window
        </button>
      </div>
      <section className="ac-demo" aria-labelledby="ac-demo-h">
        <h3 className="ac-h" id="ac-demo-h">
          Demo only <span className="ac-tag">Not in the real app</span>
        </h3>
        <p className="f-note">These are for trying jobbird out with sample data.</p>
        <div className="fields">
          <div className="field">
            <div className="f-q">Viewing as</div>
            <div className="f-a">Student</div>
            <div className="f-src">Admin is the operator's side: credit rules, costs and requests. It also opens from #admin.</div>
            <button className="s f-btn" onClick={admin}>
              Switch to Admin
            </button>
          </div>
        </div>
        <div className="ac-row ac-demo-row">
          <button
            className="s"
            onClick={() => {
              dispatch({ type: "nav/view", view: "today" });
              dispatch({ type: "demo/replay" });
            }}
          >
            Replay the morning search
          </button>
          <button className="s" onClick={() => dispatch({ type: "demo/useUp" })}>
            Use up credits
          </button>
          <button
            className="s"
            onClick={() => {
              dispatch({ type: "account/deleted" });
              dispatch({ type: "auth/gateNote", text: "" });
            }}
          >
            Erase and start as a new person
          </button>
        </div>
      </section>
    </>
  );
}

// ---------- CV and facts ----------

function CvTab() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const { profile, flag } = state.account;
  const cv = currentCv(profile);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const addRef = useRef<HTMLInputElement>(null);

  const add = () => {
    const t = text.trim();
    if (!t) {
      return;
    }
    const fact: Fact = { id: nextFactId(profile), text: t, addedAt: TODAY };
    backend.addFact(t).catch(() => {});
    dispatch({ type: "account/addFact", fact });
    setText("");
    addRef.current?.focus();
  };
  const remove = (f: Fact) => {
    dispatch({ type: "account/removeFact", id: f.id });
    addRef.current?.focus();
  };

  return (
    <>
      <h2 className="jt">CV and facts</h2>
      <p className="f-note">jobbird only uses what's here. If a job needs something else, it tells you and doesn't make it up.</p>
      <div className="fields">
        <div className="field">
          <div className="f-q">Your CV</div>
          <div className="f-a">{cv ? cv.file : "No CV yet"}</div>
          <div className="f-src">{cv ? `Added ${cv.addedAt}${cv.sample ? ", the sample CV" : ""}. Tailored CVs start from this one.` : "Add one with Replace CV below. Tailored CVs start from it."}</div>
        </div>
      </div>
      <h3 className="ac-h">Facts a CV can't answer</h3>
      <div className="fields">
        <RightsRow />
        <TextRow k="start" label="When can you start?" placeholder="Leave blank to be asked on each form" />
      </div>
      <h3 className="ac-h" id="ac-facts-h">
        Anything else that's true
      </h3>
      {flag && (
        <p className="g-note ac-flag" role="status">
          {flag.count} {flag.count === 1 ? "draft" : "drafts"} used this fact.{" "}
          <button className="g-link" onClick={() => dispatch({ type: "nav/view", view: "saved" })}>
            Review {flag.count === 1 ? "it" : "them"} in Apply
          </button>
        </p>
      )}
      {profile.facts.length > 0 && (
        <ul className="fields" aria-labelledby="ac-facts-h">
          {profile.facts.map((f) => (editing === f.id ? <FactEdit key={f.id} fact={f} done={() => setEditing(null)} /> : <FactRow key={f.id} fact={f} edit={() => setEditing(f.id)} remove={() => remove(f)} />))}
        </ul>
      )}
      {!profile.facts.length && <p className="f-note">Nothing yet. Add things like a course, a licence or a skill your CV leaves out.</p>}
      <form
        className="f-edit ac-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input ref={addRef} className="note" maxLength={200} aria-label="Add a fact" placeholder="I have a full driver's licence" value={text} onChange={(e) => setText(e.currentTarget.value)} />
        <button className="s s-main" type="submit">
          Add
        </button>
      </form>
    </>
  );
}

function FactRow({ fact, edit, remove }: { fact: Fact; edit: () => void; remove: () => void }) {
  const { state } = useApp();
  const used = draftsUsingFact(state.apply, fact.id).length;
  return (
    <li className="field">
      <div className="f-a">{fact.text}</div>
      {used > 0 && (
        <div className="f-src">
          Used in {used} {used === 1 ? "draft" : "drafts"}
        </div>
      )}
      <div className="f-btn ac-btns">
        <button className="s" aria-label={`Change: ${fact.text}`} onClick={edit}>
          Change
        </button>
        <button className="s" aria-label={`Remove: ${fact.text}`} onClick={remove}>
          Remove
        </button>
      </div>
    </li>
  );
}

function FactEdit({ fact, done }: { fact: Fact; done: () => void }) {
  const { dispatch } = useApp();
  const [text, setText] = useState(fact.text);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const save = () => {
    const t = text.trim();
    if (t && t !== fact.text) {
      dispatch({ type: "account/editFact", id: fact.id, text: t });
    }
    done();
  };
  return (
    <li className="field ac-factedit">
      <form
        className="f-edit"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          ref={input}
          className="note"
          maxLength={200}
          aria-label="Change this fact"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              done();
            }
          }}
        />
        <button className="s s-main" type="submit">
          Save
        </button>
        <button className="s" type="button" onClick={done}>
          Cancel
        </button>
      </form>
    </li>
  );
}

// ---------- Search and apply ----------

function SearchTab() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const a = state.account.account;
  const morning = state.credits.morning;
  const save = (patch: Partial<Account>, note = "Saved.") => {
    backend.saveAccount(patch).catch(() => {});
    dispatch({ type: "account/patch", patch, note });
  };
  const toggle = (k: "titles" | "places" | "levels") => (value: string, on: boolean) => {
    const next = on ? [...a[k], value] : a[k].filter((x) => x !== value);
    if (!next.length) {
      dispatch({ type: "account/note", text: "Keep at least one, or turn morning search off." });
      return;
    }
    save({ [k]: next });
  };
  return (
    <>
      <h2 className="jt">Search and apply</h2>
      <h3 className="ac-h">Jobs</h3>
      <Picks label="Jobs" options={[...new Set([...TITLES, ...a.titles])]} chosen={a.titles} onToggle={toggle("titles")} />
      <h3 className="ac-h">Where</h3>
      <Picks label="Where" options={[...new Set([...PLACES, ...a.places])]} chosen={a.places} onToggle={toggle("places")} />
      <h3 className="ac-h">Level</h3>
      <Picks label="Level" options={LEVELS} chosen={a.levels} onToggle={toggle("levels")} />
      <h3 className="ac-h">In your own words</h3>
      <label className="field ac-in">
        <span className="f-q">What do you want from your next job? jobbird reads this every morning and never changes it.</span>
        <textarea
          className="note ac-area"
          key={a.words}
          rows={3}
          maxLength={1000}
          placeholder="Small teams, real users, no consulting"
          defaultValue={a.words}
          onBlur={(e) => {
            const words = e.currentTarget.value.trim();
            if (words !== a.words) {
              save({ words });
            }
          }}
        />
      </label>
      <h3 className="ac-h">Morning search</h3>
      <div className="fields">
        <label className="ac-toggle">
          <span>
            <b>Search each morning at 7:00</b>
            <small>Uses {credits(state.credits.rules.search)} each day it runs.</small>
          </span>
          <input
            type="checkbox"
            checked={morning}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              dispatch({ type: "credits/morning", on });
              dispatch({ type: "account/note", text: on ? "Morning search is on." : "Morning search is off. No new jobs arrive." });
            }}
          />
        </label>
      </div>
      <h3 className="ac-h">Replies</h3>
      <div className="fields">
        <ToggleRow k="watchMail" title="Watch my Gmail for replies" sub="Only emails from companies you applied to. It can't send, reply or delete." />
      </div>
      <h3 className="ac-h">Browser helper</h3>
      <div className="fields">
        <div className="field">
          <div className="f-q">{a.helper ? "Added to Chrome" : "Not set up"}</div>
          <div className="f-src f-long">It fills application forms in a browser you can watch, one at a time. You check them, do any captcha and press Submit yourself. It can't press Submit, message anyone or read your LinkedIn password.</div>
          <button className="s f-btn" onClick={() => save({ helper: !a.helper }, a.helper ? "Browser helper removed. jobbird can't fill forms until you add it again." : "Browser helper added.")}>
            {a.helper ? "Remove helper" : "Add to Chrome"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---------- Data and privacy ----------

function PrivacyTab() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const deleting = state.account.deleting;
  const [word, setWord] = useState("");
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(deleting);
  useEffect(() => {
    if (deleting) {
      input.current?.focus();
    } else if (wasOpen.current) {
      opener.current?.focus();
    }
    wasOpen.current = deleting;
  }, [deleting]);

  const confirm = () => {
    if (word.trim().toLowerCase() !== "delete") {
      setErr("Type the word delete to confirm.");
      input.current?.focus();
      return;
    }
    backend.deleteAccount().catch(() => {});
    dispatch({ type: "account/deleted" });
  };

  let danger: ReactNode;
  if (deleting) {
    danger = (
      <form
        className="ac-danger"
        onSubmit={(e) => {
          e.preventDefault();
          confirm();
        }}
      >
        <label className="f-q" htmlFor="ac-del">
          This removes everything above and can't be undone. Type <b>delete</b> to confirm.
        </label>
        <div className="f-edit">
          <input
            ref={input}
            className="note"
            id="ac-del"
            autoComplete="off"
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? "ac-delerr" : undefined}
            value={word}
            onChange={(e) => {
              setWord(e.currentTarget.value);
              setErr("");
            }}
          />
          <button className="s" type="submit">
            Delete my account
          </button>
          <button
            className="s"
            type="button"
            onClick={() => {
              setWord("");
              setErr("");
              dispatch({ type: "account/deleting", on: false });
            }}
          >
            Keep my account
          </button>
        </div>
        <p className="ac-err" id="ac-delerr" role="alert">
          {err}
        </p>
      </form>
    );
  } else {
    danger = (
      <>
        <p className="f-note">Removes your CV, facts, jobs and history for good.</p>
        <div className="ac-row">
          <button className="s" ref={opener} onClick={() => dispatch({ type: "account/deleting", on: true })}>
            Delete my account…
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <h2 className="jt">Data and privacy</h2>
      <h3 className="ac-h">What jobbird keeps</h3>
      <ul className="ac-list">
        <li>Your name, email and mobile.</li>
        <li>Your CV, facts, search choices and what you wrote in your own words.</li>
        <li>Jobs you saved, your yes and no answers, and your tailored CVs.</li>
        <li>Credits you used.</li>
        <li>If you turn on replies: who wrote, the date, the kind of reply and a one line summary. Not the whole email.</li>
      </ul>
      <h3 className="ac-h">Who else sees it</h3>
      <ul className="ac-list">
        <li>The AI service that scores jobs and rewords your CV sees your CV, facts and what you wrote in your own words.</li>
        <li>If you turn on replies, the AI service sees emails from companies you applied to, to work out what they mean.</li>
        <li>The admin sees how many credits you used and what they cost. Never your CV, answers or job list.</li>
        <li>Job listings come from a data service. It only gets your search choices.</li>
      </ul>
      <h3 className="ac-h">Delete your account</h3>
      {danger}
    </>
  );
}

// ---------- The bar under the page ----------

function AccountBar() {
  const { state, dispatch } = useApp();
  const backend = useBackend();
  const { tab, note, profile } = state.account;
  const say = note || (tab === "search" ? "Changes apply from the next search." : "");
  let main: ReactNode = null;
  if (tab === "profile") {
    main = (
      <button
        className="b b-plain"
        onClick={() => {
          backend.signOut().catch(() => {});
          dispatch({ type: "auth/signedOut" });
        }}
      >
        Sign out
      </button>
    );
  } else if (tab === "cv") {
    main = (
      <label className="b b-yes ac-file">
        <input
          type="file"
          accept=".pdf,.doc,.docx,.txt,.md"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) {
              dispatch({ type: "account/addCv", file: file.name, id: nextCvId(profile), day: TODAY });
            }
            e.currentTarget.value = "";
          }}
        />
        Replace CV
      </label>
    );
  } else if (tab === "privacy") {
    main = (
      <button className="b b-yes" onClick={() => dispatch({ type: "account/note", text: "Demo: the real app would email you a link to your data." })}>
        Download my data
      </button>
    );
  }
  return (
    <div className="bar" data-acbar>
      <span className="q ac-saved" role="status">
        {say}
      </span>
      {main && <div className="acts">{main}</div>}
    </div>
  );
}
