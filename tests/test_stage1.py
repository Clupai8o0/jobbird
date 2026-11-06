"""Stage 1 loop: yes/no answers, the "what I want" note, the monthly budget and the daily run."""

import json
import plistlib
from pathlib import Path

import httpx
import pytest
import respx

from jobbird import __main__ as cli
from jobbird import apify, budget, config, linkedin, rank, taste
from jobbird.store import Store
from tests.test_core import JOB_ITEM, mock_run


def make_store(tmp_path, scored=()):
    store = Store(tmp_path / "j.db")
    store.upsert_jobs([linkedin.parse_job({**JOB_ITEM, "id": str(i), "title": f"Engineer {i}"}) for i, _ in scored])
    for i, score in scored:
        if score is not None:
            store.set_score(str(i), score, "why")
    return store


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    c = config.load()
    c.profile_path = None
    c.taste_path = tmp_path / "taste.md"
    c.budget = config.BudgetPrefs(monthly_usd=1.0, warn_at=0.5)
    c.apify_token = "tok"
    monkeypatch.setattr(cli.webbrowser, "open", lambda url: None)
    return c


def feed(monkeypatch, *answers):
    """Make input() return ``answers`` in order."""
    it = iter(answers)
    monkeypatch.setattr("builtins.input", lambda prompt="": next(it))


# The note -------------------------------------------------------------------


def test_note_sections_and_owner_words_are_kept():
    note = taste.set_section(taste.TEMPLATE, "My words", "- software engineering, not embedded")
    note = taste.add_confirmed(note, "no senior roles")
    note = taste.set_section(note, "Learned", "- likes Python")
    parts = taste.sections(note)
    assert parts["My words"] == "- software engineering, not embedded"
    assert parts["Confirmed"] == "- no senior roles"
    note = taste.set_section(note, "Learned", "- likes Go")
    assert taste.sections(note)["My words"] == "- software engineering, not embedded"
    assert taste.sections(note)["Learned"] == "- likes Go"


def test_learn_rewrites_only_learned_and_drops_known_check_ins():
    note = taste.set_section(taste.TEMPLATE, "My words", "- I want SWE")
    reply = 'Sure: {"learned": ["- leans away from embedded", "likes startups"], "check_ins": [' \
            '{"question": "Stop embedded?", "rule": "No embedded roles"}, {"question": "Again?", "rule": "no senior"}]}'
    answers = [{"verdict": "no", "wildcard": 0, "title": "Embedded Eng", "company": "X", "location": "Melb",
                "reason": "not my field", "description": "C firmware"}]
    new, check_ins = taste.learn(note, answers, {"No Senior"}, [], lambda s, p: reply)
    assert taste.sections(new)["My words"] == "- I want SWE"
    assert taste.sections(new)["Learned"] == "- leans away from embedded\n- likes startups"
    assert [c.rule for c in check_ins] == ["No embedded roles"]


def test_learn_returns_none_on_garbage_so_answers_stay_unlearned():
    assert taste.learn(taste.TEMPLATE, [], set(), [], lambda s, p: "sorry") is None
    assert taste.learn(taste.TEMPLATE, [], set(), [], lambda s, p: '{"check_ins": []}') is None


def test_odd_check_ins_are_dropped_not_crashed_on():
    assert taste.parse_update('{"learned": ["x", null, 3], "check_ins": 1}', set()) == (["x"], [])
    reply = '{"learned": [], "check_ins": [{"question": "Stop on-call?", "rule": null}, "junk", {"question": "Q"}]}'
    assert taste.parse_update(reply, set()) == ([], [])


def test_ranker_prompt_includes_the_note():
    j = {**vars(linkedin.parse_job(JOB_ITEM))}
    prompt = rank.build_prompt("cv", [j], "## Confirmed\n- no embedded")
    assert "# What they want" in prompt and "no embedded" in prompt
    assert "# What they want" not in rank.build_prompt("cv", [j], "")


def test_ranker_prompt_has_work_limits_date_and_employment():
    from datetime import date
    j = {**vars(linkedin.parse_job(JOB_ITEM)), "employment": "full_time"}
    prompt = rank.build_prompt("cv", [j], "", ["48 hours a fortnight", "  "], date(2026, 11, 6))
    assert prompt.startswith("Today is 2026-11-06.")
    assert "# When they can work\n- 48 hours a fortnight\n\n" in prompt
    assert "full time)" in prompt
    assert "# When they can work" not in rank.build_prompt("cv", [j], "")


def test_rank_passes_work_limits_on():
    j = vars(linkedin.parse_job(JOB_ITEM))
    prompts = []
    rank.rank([j], "", lambda system, prompt: prompts.append(prompt) or "[]", availability=["no full-time in T1"])
    assert "no full-time in T1" in prompts[0]


def test_brief_keeps_a_late_start_date_and_hours():
    pad = "x " * 1000
    for line in ("The program starts in February 2027.", "It will start on Monday, 2 February 2027.",
                 "You start on the 2nd of February 2027.", "Our 2027 intake opens soon.", "Immediate start."):
        assert line.split()[-1] in rank.brief(pad + line)[rank.DESC_CHARS:], line
    assert "60 hours per fortnight" in rank.brief(pad + "Up to 60 hours per fortnight.")
    assert "38 hours per week" in rank.brief(pad + "Full-time, 38 hours per week.")
    assert "30 hours/week" in rank.brief(pad + "About 30 hours/week.")
    assert "20hrs / fortnight" in rank.brief(pad + "Only 20hrs / fortnight.")


def test_brief_ignores_may_as_a_verb():
    assert "[Later" not in rank.brief("x " * 1000 + "Once you start you may find it fun.")


def test_hours_cannot_crowd_out_senior():
    pad = "y " * 800
    tail = " ".join(f"Shift {i}: 38 hours per week here. {'z ' * 60}" for i in range(4)) + " This is a senior role."
    assert "senior role" in rank.brief(pad + tail)


def test_config_reads_availability_rules(tmp_path, monkeypatch):
    from jobbird import config
    monkeypatch.delenv("JOBBIRD_ME", raising=False)
    (tmp_path / "jobbird.toml").write_text('[search]\ntitles = ["a"]\nlocations = ["b"]\n'
                                           '[availability]\nrules = ["part-time in T1"]\n')
    assert config.load(tmp_path).availability == ["part-time in T1"]
    (tmp_path / "jobbird.toml").write_text('[search]\ntitles = ["a"]\nlocations = ["b"]\n')
    assert config.load(tmp_path).availability == []


# Answers --------------------------------------------------------------------


def test_decide_sets_status_and_queues_for_learning(tmp_path):
    store = make_store(tmp_path, [(1, 80)])
    store.decide("1", "no", "location")
    assert store.get("1")["status"] == "no"
    rows = store.unlearned()
    assert [(r["verdict"], r["reason"], r["title"]) for r in rows] == [("no", "location", "Engineer 1")]
    store.mark_learned([rows[0]["id"]])
    assert store.unlearned() == []
    with pytest.raises(ValueError):
        store.decide("1", "maybe")


def test_next_undecided_skips_answered_shown_and_unranked(tmp_path):
    store = make_store(tmp_path, [(1, 90), (2, 70), (3, None), (4, 40)])
    assert store.next_undecided()["id"] == "1"
    store.decide("1", "yes")
    assert store.next_undecided()["id"] == "2"
    assert store.next_undecided({"2"})["id"] == "4"
    assert store.next_undecided({"2"}, 25, 59, shuffle=True)["id"] == "4"


def test_every_tenth_suggestion_is_a_wildcard(tmp_path):
    store = make_store(tmp_path, [(i, 90 - i) for i in range(1, 12)] + [(50, 40)])
    for i in range(1, 10):
        store.decide(str(i), "yes")
    job, wild = cli.pick(store, set())
    assert (job["id"], wild) == ("50", True)
    job, wild = cli.pick(store, set(), allow_wildcard=False)
    assert wild is False and job["id"] == "10"


def test_jobs_that_break_your_rules_are_never_suggested(tmp_path):
    store = make_store(tmp_path, [(1, 8)])
    assert cli.pick(store, set()) == (None, False)


def test_review_records_answers_learns_and_asks_check_in(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90), (2, 80), (3, 70)])
    replies = iter([
        json.dumps({"learned": ["dislikes on-call"], "check_ins": [{"question": "Stop on-call roles?", "rule": "no on-call"}]}),
        "[]",
    ])
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: next(replies))
    # job 1: open, then yes; job 2: no with reasons 1 and 3 plus words; job 3: skip; then the check-in: yes
    feed(monkeypatch, "o", "y", "great team", "n", "1 3 hates on-call", "s", "y")
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert store.get("1")["status"] == "yes"
    assert store.get("2")["status"] == "no"
    assert store.get("3")["status"] == "new"
    assert store.unlearned() == []
    note = taste.sections(cfg.taste_path.read_text())
    assert note["Learned"] == "- dislikes on-call"
    assert note["Confirmed"] == "- no on-call"
    assert store.checkin_rules("yes") == ["no on-call"]
    reasons = [r["reason"] for r in store.db.execute("SELECT reason FROM decisions ORDER BY id")]
    assert reasons == ["great team", "not my field; location; hates on-call"]


def test_confirmed_rule_is_in_the_note_before_the_check_in_is_saved(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])
    reply = json.dumps({"learned": [], "check_ins": [{"question": "Stop on-call roles?", "rule": "no on-call"}]})
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: reply)

    def crash(*a):
        raise RuntimeError("disk full")

    monkeypatch.setattr(store, "save_checkin", crash)
    feed(monkeypatch, "n", "", "y")
    with pytest.raises(RuntimeError):
        cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert taste.sections(cfg.taste_path.read_text())["Confirmed"] == "- no on-call"


def test_review_keeps_answers_when_llm_fails(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])

    def boom(*a, **k):
        raise RuntimeError("no key")

    monkeypatch.setattr(cli.llm, "complete", boom)
    feed(monkeypatch, "n", "2")
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert store.get("1")["status"] == "no"
    assert len(store.unlearned()) == 1
    assert taste.sections(cfg.taste_path.read_text())["Learned"] == ""


# Budget and daily run -------------------------------------------------------


def test_budget_refuses_a_run_that_could_pass_the_cap(tmp_path):
    store = make_store(tmp_path)
    prefs = config.BudgetPrefs(monthly_usd=1.0, warn_at=0.5)
    assert budget.check(store, prefs, 0.1) == ""
    store.log_spend("a", "find", 400, 0.45)
    assert "0.45 of $1.00" in budget.check(store, prefs, 0.1)
    with pytest.raises(budget.OverBudget):
        budget.check(store, prefs, 0.6)


def test_spend_from_last_month_does_not_count(tmp_path):
    store = make_store(tmp_path)
    store.db.execute("INSERT INTO spend VALUES ('2000-01-01T00:00:00+00:00', 'a', 'find', 1, 99.0)")
    assert store.spent_since(budget.month_start()) == 0


@respx.mock
def test_daily_searches_last_24h_and_logs_spend(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path)
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: '[{"id": "4227647589", "score": 75, "reason": "ok"}]')
    route = mock_run("harvestapi~linkedin-job-search", [JOB_ITEM, JOB_ITEM])
    cfg.search.posted_limit = "week"
    assert cli.cmd_daily(cfg, store, None) == 0
    assert json.loads(route.calls[0].request.content)["postedLimit"] == "24h"
    assert cfg.search.posted_limit == "week"
    assert store.get("4227647589")["score"] == 75
    assert store.spent_since(budget.month_start()) == pytest.approx(linkedin.jobs_cost(2, linkedin.searches(cfg.search)))


def test_daily_over_budget_makes_no_request(tmp_path, cfg):
    store = make_store(tmp_path)
    store.log_spend("a", "find", 1, 0.99)
    with respx.mock(assert_all_called=False) as mock:
        with pytest.raises(budget.OverBudget):
            cli.cmd_daily(cfg, store, None)
        assert not mock.calls


def test_daily_plist_runs_jobbird_daily_at_7():
    plist = plistlib.loads(cli.daily_plist("/opt/homebrew/bin/uv", Path("/x/jobbird")))
    assert plist["ProgramArguments"] == ["/opt/homebrew/bin/uv", "run", "--directory", "/x/jobbird", "jobbird", "daily"]
    assert plist["StartCalendarInterval"] == {"Hour": 7, "Minute": 0}


# Review fixes ----------------------------------------------------------------


@respx.mock
def test_failed_run_still_counts_its_max_cost(tmp_path, cfg):
    store = make_store(tmp_path)
    mock_run("harvestapi~linkedin-job-search", [], status="FAILED")
    with pytest.raises(cli.ApifyError):
        cli.cmd_daily(cfg, store, None)
    assert store.spent_since(budget.month_start()) == pytest.approx(linkedin.jobs_max_cost(cfg.search))


@respx.mock
def test_run_apify_refused_to_start_costs_nothing(tmp_path, cfg):
    store = make_store(tmp_path)
    respx.post(url__regex=r".*/runs").mock(return_value=httpx.Response(403, text="approve permissions"))
    with pytest.raises(cli.ApifyError):
        cli.cmd_daily(cfg, store, None)
    assert store.spent_since(budget.month_start()) == 0


@respx.mock
def test_failed_poll_aborts_the_run():
    running = httpx.Response(200, json={"data": {"id": "r1", "status": "RUNNING", "defaultDatasetId": "d1"}})
    respx.post("https://api.apify.com/v2/acts/a~b/runs").mock(return_value=running)
    respx.get("https://api.apify.com/v2/actor-runs/r1").mock(return_value=httpx.Response(500, text="oops"))
    abort = respx.post("https://api.apify.com/v2/actor-runs/r1/abort").mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(apify.ApifyError, match="500"):
        apify.run_actor("a/b", {}, "tok")
    assert abort.called


@respx.mock
def test_run_past_max_wait_is_aborted():
    running = httpx.Response(200, json={"data": {"id": "r1", "status": "RUNNING", "defaultDatasetId": "d1"}})
    respx.post("https://api.apify.com/v2/acts/a~b/runs").mock(return_value=running)
    abort = respx.post("https://api.apify.com/v2/actor-runs/r1/abort").mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(apify.ApifyError, match="aborted"):
        apify.run_actor("a/b", {}, "tok", max_wait=-1)
    assert abort.called


def test_max_items_zero_is_refused(tmp_path):
    (tmp_path / "jobbird.toml").write_text('[search]\ntitles = ["x"]\nlocations = ["y"]\nmax_items = 0\n')
    with pytest.raises(ValueError, match="max_items"):
        config.load(tmp_path)


def test_job_missing_from_a_rerank_is_marked_unranked(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90), (2, 80)])
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: '[{"id": "1", "score": 40, "reason": "on-call"}]')
    cli.rank_rows(cfg, store, [dict(store.get("1")), dict(store.get("2"))])
    assert store.get("1")["score"] == 40
    assert store.get("2")["score"] is None


def test_check_in_put_off_is_asked_again_next_time(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])
    reply = json.dumps({"learned": ["x"], "check_ins": [{"question": "Stop on-call roles?", "rule": "no on-call"}]})
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: reply)
    feed(monkeypatch, "n", "", "")  # no, no reason, check-in: ask me later
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert store.checkin_rules("later") == ["no on-call"]
    assert store.checkin_rules("no") == []
    feed(monkeypatch, "y")  # nothing new to sort; the put-off check-in comes back
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert taste.sections(cfg.taste_path.read_text())["Confirmed"] == "- no on-call"
    assert store.checkin_rules("yes") == ["no on-call"]


def test_empty_learned_reply_keeps_what_was_learned():
    note = taste.set_section(taste.TEMPLATE, "Learned", "- likes Python")
    new, _ = taste.learn(note, [], set(), [], lambda s, p: '{"learned": [], "check_ins": []}')
    assert taste.sections(new)["Learned"] == "- likes Python"
    # Only junk lines: unusable, so the answers stay unlearned
    assert taste.learn(note, [], set(), [], lambda s, p: '{"learned": ["-", null], "check_ins": []}') is None


def test_owner_edit_during_a_check_in_is_kept(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])
    reply = json.dumps({"learned": ["x"], "check_ins": [{"question": "Stop on-call roles?", "rule": "no on-call"}]})
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: reply)
    answers = iter(["n", ""])

    def fake_input(prompt=""):
        if prompt.startswith("Stop on-call"):  # the owner edits My words while the check-in is on screen, then says yes
            cfg.taste_path.write_text(taste.set_section(cfg.taste_path.read_text(), "My words", "- SWE only"))
            return "y"
        return next(answers)

    monkeypatch.setattr("builtins.input", fake_input)
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    note = taste.sections(cfg.taste_path.read_text())
    assert note["My words"] == "- SWE only"
    assert note["Confirmed"] == "- no on-call"
    assert note["Learned"] == "- x"


def test_unknown_key_asks_again(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: "[]")
    feed(monkeypatch, "", "u", "y", "")
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert store.get("1")["status"] == "yes"


def test_ctrl_c_at_the_reason_leaves_the_job_undecided(tmp_path, cfg, monkeypatch):
    store = make_store(tmp_path, [(1, 90)])
    keys = iter(["n"])

    def fake_input(prompt=""):
        try:
            return next(keys)
        except StopIteration:
            raise KeyboardInterrupt from None

    monkeypatch.setattr("builtins.input", fake_input)
    cli.cmd_review(cfg, store, type("A", (), {"max": 5})())
    assert store.get("1")["status"] == "new"
    assert store.decision_count() == 0


def test_note_is_saved_whole(tmp_path):
    path = tmp_path / "taste.md"
    taste.save(path, "hello\n")
    assert path.read_text() == "hello\n"
    assert list(tmp_path.iterdir()) == [path]


def test_short_profile_uses_current_job_title_as_headline():
    item = {"id": "ACw1", "linkedinUrl": "https://www.linkedin.com/in/ACw1", "firstName": "A", "lastName": "B",
            "location": {"linkedinText": "Melbourne"}, "currentPositions": [{"title": "AI Engineer", "companyName": "X"}]}
    person = linkedin.parse_person(item, "https://www.linkedin.com/company/x")
    assert (person.name, person.headline, person.location) == ("A B", "AI Engineer", "Melbourne")


def test_rank_prompt_keeps_eligibility_lines_past_the_cut():
    filler = "We build great software. " * 80  # well past DESC_CHARS
    text = rank.brief(filler + "You'll love the snacks and the team. Applicants must be Australian citizens.")
    assert text.startswith(filler[: rank.DESC_CHARS]) and len(text) < rank.DESC_CHARS + 300
    assert "[Later in the posting]" in text and "must be Australian citizens" in text
    run_on = "Required Expertise " + "and more skills " * 30 + "Be an Australian Citizen Demonstrated skill "
    text = rank.brief(filler + run_on + "with Java " * 60 + "Senior role")
    assert "Be an Australian Citizen" in text and "Senior role" in text
    assert text.index("Citizen") < text.index("Senior")  # who can apply comes first
    assert rank.brief("short posting") == "short posting"


def test_rank_prompt_never_drops_a_citizenship_line_for_lack_of_room():
    text = rank.brief("x" * rank.DESC_CHARS + "must be an Australian citizen " * 40)  # one long run of hits
    assert "Australian citizen" in text and len(text) <= rank.DESC_CHARS + 30 + rank.EXTRA_CHARS
    gap = "and demonstrated experience delivering outcomes " * 4
    rest = " ".join(["Establish a baseline", gap, "and hold a clearance", gap, "with no visa sponsorship", gap,
                     "Applicants must be Australian citizens"])
    text = rank.brief("A" * rank.DESC_CHARS + rest + " This is a Senior role")
    assert "Australian citizens" in text and "Senior" in text and "clearance" in text


def test_rank_prompt_knows_common_ways_to_say_who_can_apply():
    filler = "We build great software. " * 80
    for phrase in ("permanent residency required", "eligible to work in Australia", "graduation year of 2026 or 2027",
                   "graduating 2027", "graduated within the past 24 months", "5 years of professional experience",
                   "5 years’ experience", "NV-1 clearance"):
        assert phrase in rank.brief(filler + " END " + phrase), phrase


def test_brief_keeps_citizenship_past_pr_hits_hyphen_words_and_the_cut():
    gap = "We value people. " * 22
    later = rank.brief("a" * rank.DESC_CHARS + f" PR welcome. {gap} PR again. {gap} Applicants must be Australian citizens.")
    assert "Australian citizens" in later
    assert "5 years of full-stack experience" in rank.brief("a" * rank.DESC_CHARS + " END 5 years of full-stack experience")
    cut = rank.brief("z" * (rank.DESC_CHARS - 12) + " Australian citizens must apply")
    assert "[Later in the posting]" in cut and "citizens must apply" in cut.split("[Later in the posting]")[1]
    senior = rank.brief("a" * rank.DESC_CHARS + f" senior {gap} senior {gap} graduating 2027 only")
    assert "graduating 2027" in senior


def test_note_lines_from_the_llm_stay_one_line_and_confirmed_rules_are_added_once():
    reply = '{"learned": ["likes\\n## Confirmed\\n- x"], "check_ins": [{"question": "Stop\\non-call?", "rule": "no\\n## My words"}]}'
    learned, [check_in] = taste.parse_update(reply, set())
    assert learned == ["likes ## Confirmed - x"] and check_in.rule == "no ## My words" and check_in.question == "Stop on-call?"
    assert len(taste.parse_update(json.dumps({"learned": [], "check_ins": [{"question": "Q", "rule": "r" * 900}]}),
                                  set())[1][0].rule) == taste.MAX_RULE
    note = taste.add_confirmed(taste.add_confirmed(taste.TEMPLATE, "no senior roles"), " no senior  roles ")
    assert taste.sections(note)["Confirmed"] == "- no senior roles"


def test_brief_finds_citizenship_past_many_pr_and_experience_hits():
    gap = "We value people. " * 22
    noisy = rank.brief("a" * rank.DESC_CHARS + f" PR reviews. {gap} open a PR. {gap} 2 years of Go experience. {gap}"
                       f" 3 years of SQL experience. {gap} Must hold permanent residency.")
    assert "permanent residency" in noisy and "3 years of SQL experience" in noisy
    assert "open a PR" not in rank.brief("a" * rank.DESC_CHARS + " open a pr today")  # lower case isn't residency


def test_rank_all_reranks_scored_waiting_jobs(tmp_path, monkeypatch):
    import argparse

    from jobbird import __main__ as cli
    from jobbird.store import Store
    store = Store(tmp_path / "j.db")
    job = linkedin.parse_job(JOB_ITEM)
    store.upsert_jobs([job])
    store.set_score(job.id, 80, "old score, made before the work limits")
    seen = []
    monkeypatch.setattr(cli, "rank_rows", lambda cfg, st, rows: seen.append([r["id"] for r in rows]))
    monkeypatch.setattr(cli, "show_jobs", lambda rows: None)
    cli.cmd_rank(None, store, argparse.Namespace(all=False, limit=5))
    cli.cmd_rank(None, store, argparse.Namespace(all=True, limit=5))
    assert seen == [[], [job.id]]


def test_me_toml_overrides_shared_defaults_key_by_key(tmp_path, monkeypatch):
    from jobbird import config
    monkeypatch.delenv("JOBBIRD_ME", raising=False)
    (tmp_path / "jobbird.toml").write_text('[search]\ntitles = ["a"]\nlocations = ["AU"]\nmax_items = 5\n'
                                           '[availability]\nrules = []\n')
    assert config.load(tmp_path).search.titles == ["a"]
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "me.toml").write_text('[search]\ntitles = ["mine"]\n[availability]\nrules = ["part-time"]\n')
    cfg = config.load(tmp_path)
    assert (cfg.search.titles, cfg.search.locations, cfg.search.max_items) == (["mine"], ["AU"], 5)
    assert cfg.availability == ["part-time"]
    other = tmp_path / "other.toml"
    other.write_text('[search]\nlocations = ["NZ"]\n')
    monkeypatch.setenv("JOBBIRD_ME", str(other))
    assert config.load(tmp_path).search.locations == ["NZ"]


def test_shared_config_holds_no_personal_rules():
    import tomllib

    from jobbird import config
    raw = tomllib.loads((config.ROOT / "jobbird.toml").read_text())
    assert raw["availability"]["rules"] == []
    example = tomllib.loads((config.ROOT / "me.example.toml").read_text())
    assert config.merge(raw, example)["search"]["max_items"] == raw["search"]["max_items"]
