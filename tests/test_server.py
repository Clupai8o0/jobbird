"""The local server behind the yes/no page."""

import json

import pytest
from fastapi.testclient import TestClient

from jobbird import __main__ as cli
from jobbird import config, linkedin, server, tailor, taste
from jobbird.store import Store
from tests.test_core import JOB_ITEM
from tests.test_tailor import FACTS, MASTER, reply


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    def no_llm(*a, **k):
        raise RuntimeError("no real LLM calls in tests")

    monkeypatch.setattr(cli.llm, "complete", no_llm)
    c = config.load()
    c.db_path = tmp_path / "j.db"
    c.taste_path = tmp_path / "taste.md"
    c.facts_path = tmp_path / "facts.md"
    c.profile_path = tmp_path / "cv-master.md"
    c.profile_path.write_text(MASTER)
    c.facts_path.write_text(FACTS)
    return c


def add_jobs(cfg, scores, **over):
    store = Store(cfg.db_path)
    store.upsert_jobs([linkedin.parse_job({**JOB_ITEM, "id": str(i), "title": f"Engineer {i}", **over})
                       for i, _ in scores])
    for i, score in scores:
        store.set_score(str(i), score, "why")
    return store


def client(cfg) -> TestClient:
    return TestClient(server.create_app(cfg, extra_hosts=("testserver",), run=lambda fn: fn()))


def test_sort_skip_and_undo(cfg):
    store = add_jobs(cfg, [(1, 90), (2, 80), (3, 5)])
    c = client(cfg)
    assert c.get("/api/next").json()["job"]["id"] == "1"
    assert c.get("/api/next").json()["job"]["id"] == "1"  # the same card until it's answered
    assert c.post("/api/jobs/1/decide", json={"verdict": "yes", "reason": "great team"}).json() == {"ok": True}
    assert store.get("1")["status"] == "yes"
    assert c.post("/api/jobs/1/decide", json={"verdict": "no"}).status_code == 409
    assert c.get("/api/next").json()["job"]["id"] == "2"
    c.post("/api/jobs/2/skip", json={})
    assert c.get("/api/next").json() == {"job": None, "wildcard": False, "skipped": 1}  # job 3 breaks a rule
    c.post("/api/skips/clear", json={})
    assert c.get("/api/next").json()["job"]["id"] == "2"
    c.post("/api/undo", json={})
    assert store.get("1")["status"] == "new" and c.get("/api/next").json()["job"]["id"] == "1"
    assert c.post("/api/undo", json={}).status_code == 409  # nothing left to take back
    state = c.get("/api/state").json()
    assert state["waiting"] == 2 and state["unlearned"] == 0 and state["reasons"]["1"] == "not my field"


def test_only_this_page_on_this_mac_may_write(cfg):
    add_jobs(cfg, [(1, 90)])
    c = client(cfg)
    assert c.post("/api/jobs/1/decide", data={"verdict": "yes"}).status_code == 415  # a form from any website
    assert c.post("/api/jobs/1/decide", json={"verdict": "yes"},
                  headers={"Origin": "https://evil.example"}).status_code == 403
    assert c.get("/api/state", headers={"Host": "evil.example"}).status_code == 400  # DNS rebinding
    assert c.post("/api/jobs/1/decide", json={"verdict": "maybe"}).status_code == 422
    ok = c.post("/api/jobs/1/decide", json={"verdict": "yes"}, headers={"Origin": "http://testserver"})
    assert ok.status_code == 200


def test_answers_are_learned_and_check_ins_wait_for_the_page(cfg, monkeypatch):
    store = add_jobs(cfg, [(i, 90 - i) for i in range(1, 7)])
    learned = json.dumps({"learned": ["likes small teams"],
                          "check_ins": [{"question": "Stop on-call roles?", "rule": "no on-call"}]})
    replies = iter([learned] + ["[]"] * 5)
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: next(replies))
    c = client(cfg)
    for i in range(1, server.LEARN_EVERY + 1):
        c.post(f"/api/jobs/{i}/decide", json={"verdict": "no", "reason": "on-call"})
    assert store.unlearned() == []
    assert taste.sections(cfg.taste_path.read_text())["Learned"] == "- likes small teams"
    state = c.get("/api/state").json()
    assert state["checkins"] == [{"rule": "no on-call", "question": "Stop on-call roles?"}]
    assert c.post("/api/checkins", json={"rule": "no on-call", "answer": "yes"}).json() == {"ok": True}
    assert taste.sections(cfg.taste_path.read_text())["Confirmed"] == "- no on-call"
    assert store.checkin_rules("yes") == ["no on-call"]
    assert c.get("/api/state").json()["checkins"] == []
    assert c.post("/api/checkins", json={"rule": "no on-call", "answer": "no"}).status_code == 404


def test_cv_is_made_in_the_background_and_served(cfg, monkeypatch):
    add_jobs(cfg, [(4227647589, 90)])
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: reply())
    monkeypatch.setattr(tailor, "to_pdf", lambda html, pdf: False)
    c = client(cfg)
    c.post("/api/jobs/4227647589/decide", json={"verdict": "yes"})
    assert c.post("/api/jobs/4227647589/cv", json={}).json() == {"ok": True}
    [job] = c.get("/api/state").json()["yes"]
    assert job["cv"]["state"] == "done" and set(job["cv"]["files"]) == {"md", "report"}
    md = c.get(job["cv"]["files"]["md"])
    assert md.status_code == 200 and md.text.startswith("# Sam Example")
    assert md.headers["content-type"].startswith("text/plain")
    assert c.get("/files/cvs/..%2Fj.db").status_code == 404
    assert c.get("/files/cvs/x.html").status_code == 404


def test_failed_cv_shows_why(cfg, monkeypatch):
    add_jobs(cfg, [(4227647589, 90)])
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: "not json")
    c = client(cfg)
    c.post("/api/jobs/4227647589/decide", json={"verdict": "yes"})
    c.post("/api/jobs/4227647589/cv", json={})
    cv = c.get("/api/state").json()["yes"][0]["cv"]
    assert cv["state"] == "failed" and cv["error"]


def test_links_that_are_not_web_links_are_dropped(cfg):
    add_jobs(cfg, [(1, 90)], linkedinUrl="javascript:alert(1)")
    job = client(cfg).get("/api/next").json()["job"]
    assert job["url"] == ""


def test_a_failed_learn_waits_for_a_new_answer(cfg, monkeypatch):
    calls = []

    def broken(*a, **k):
        calls.append(1)
        raise RuntimeError("LLM down")

    monkeypatch.setattr(cli.llm, "complete", broken)
    store = add_jobs(cfg, [(1, 90), (2, 5)])
    c = client(cfg)
    c.post("/api/jobs/1/decide", json={"verdict": "no"})  # the last card: learn now
    for _ in range(3):  # the page polls while the queue is empty
        assert c.get("/api/next").json()["job"] is None
    assert len(calls) == 1 and "Couldn't learn" in c.get("/api/state").json()["message"]
    c.post("/api/jobs/2/skip", json={})
    assert len(calls) == 1  # nothing new to learn from
    c.post("/api/undo", json={})
    learned = json.dumps({"learned": ["no IBM"], "check_ins": []})
    replies = iter([learned] + ["[]"] * 5)
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: next(replies))
    c.post("/api/jobs/1/decide", json={"verdict": "no"})  # a new answer, so it's tried again
    assert store.unlearned() == []


def test_looking_at_cards_never_starts_paid_work(cfg, monkeypatch):
    calls = []
    monkeypatch.setattr(cli.llm, "complete", lambda *a, **k: calls.append(1) or "[]")
    store = add_jobs(cfg, [(1, 90), (2, 80)])
    store.decide("1", "no", "", False)
    store.decide("2", "no", "", False)
    c = client(cfg)
    for _ in range(3):
        assert c.get("/api/next").json()["job"] is None
        c.get("/api/state")
    assert calls == [] and len(store.unlearned()) == 2


def test_other_sites_and_unanswered_jobs_are_refused(cfg):
    add_jobs(cfg, [(1, 90)])
    c = client(cfg)
    assert c.get("/api/state", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert c.get("/api/state", headers={"Sec-Fetch-Site": "same-site"}).status_code == 403  # another localhost port
    assert c.get("/api/state", headers={"Sec-Fetch-Site": "same-origin"}).status_code == 200
    assert c.get("/api/state", headers={"Sec-Fetch-Site": "none"}).status_code == 200  # typed in the address bar
    assert c.post("/api/jobs/1/cv", json={}).status_code == 409  # not a yes


def test_answers_given_while_learning_runs_are_learned_after(cfg, monkeypatch):
    store = add_jobs(cfg, [(i, 90 - i) for i in range(1, 7)])
    queued = []
    c = TestClient(server.create_app(cfg, extra_hosts=("testserver",), run=queued.append))  # tasks run by hand
    for i in range(1, server.LEARN_EVERY + 1):
        c.post(f"/api/jobs/{i}/decide", json={"verdict": "no"})
    learned = json.dumps({"learned": ["no IBM"], "check_ins": []})
    calls = []

    def llm(*a, **k):
        calls.append(1)
        if len(calls) == 1:  # the owner answers the last card while the LLM thinks
            c.post("/api/jobs/6/decide", json={"verdict": "no"})
        return learned  # the ranker ignores it

    monkeypatch.setattr(cli.llm, "complete", llm)
    assert len(queued) == 1
    queued.pop(0)()
    assert len(store.unlearned()) == 1 and len(queued) == 1  # queued again once the first learn ended
    queued.pop(0)()
    assert store.unlearned() == [] and queued == []
