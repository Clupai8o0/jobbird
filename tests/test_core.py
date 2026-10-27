import json

import httpx
import pytest
import respx

from jobbird import apify, linkedin, rank
from jobbird.config import PeoplePrefs, SearchPrefs
from jobbird.store import Store

# Trimmed from the harvestapi/linkedin-job-search README example.
JOB_ITEM = {
    "id": "4227647589",
    "title": "Associate Data Engineer",
    "linkedinUrl": "https://www.linkedin.com/jobs/view/4227647589/",
    "postedDate": "2025-05-14T17:12:41.000Z",
    "descriptionText": "Working SQL knowledge...",
    "location": {"linkedinText": "Greenwood Village, CO", "parsed": {"text": "Greenwood Village, CO, United States"}},
    "employmentType": "full_time",
    "workplaceType": "on_site",
    "easyApplyUrl": None,
    "applyMethod": {"companyApplyUrl": "https://recruiting.paylocity.com/x", "type": "OffsiteApply"},
    "applicants": 1,
    "salary": {"text": "80,000 - 85,000 USD"},
    "company": {"name": "East Daley Analytics", "linkedinUrl": "https://www.linkedin.com/company/east-daley-analytics"},
}

PERSON_ITEM = {
    "id": "ACoAACLevxs",
    "publicIdentifier": "towhid-rahman",
    "linkedinUrl": "https://www.linkedin.com/in/towhid-rahman",
    "firstName": "Towhid",
    "lastName": "Rahman",
    "headline": "Engineering Manager",
    "location": {"linkedinText": "Los Angeles, California, United States"},
}

PREFS = SearchPrefs(titles=["software engineer"], locations=["Melbourne"], experience_levels=["entry"])


def test_parse_job_maps_actor_fields():
    job = linkedin.parse_job(JOB_ITEM)
    assert job.company == "East Daley Analytics"
    assert job.company_url.endswith("/east-daley-analytics")
    assert job.location == "Greenwood Village, CO"
    assert job.apply_url == "https://recruiting.paylocity.com/x"
    assert job.easy_apply is False
    assert job.salary == "80,000 - 85,000 USD"


def test_parse_job_skips_items_without_id_or_title():
    assert linkedin.parse_job({"title": "x"}) is None
    assert linkedin.parse_job({"id": "1"}) is None


def test_jobs_input_only_sends_set_filters():
    run_input = linkedin.jobs_input(PREFS)
    assert run_input["experienceLevel"] == ["entry"]
    assert "workplaceType" not in run_input
    assert "easyApply" not in run_input


def mock_run(actor: str, items, status: str = "SUCCEEDED"):
    """Mock start -> one poll -> dataset for ``actor``; returns the start route."""
    start = respx.post(f"https://api.apify.com/v2/acts/{actor}/runs").mock(
        return_value=httpx.Response(201, json={"data": {"id": "r1", "status": "RUNNING", "defaultDatasetId": "d1"}})
    )
    respx.get("https://api.apify.com/v2/actor-runs/r1").mock(
        return_value=httpx.Response(200, json={"data": {"id": "r1", "status": status, "defaultDatasetId": "d1"}})
    )
    respx.get("https://api.apify.com/v2/datasets/d1/items").mock(return_value=httpx.Response(200, json=items))
    return start


@respx.mock
def test_search_jobs_calls_actor_and_dedups():
    route = mock_run("harvestapi~linkedin-job-search", [JOB_ITEM, JOB_ITEM])
    jobs, billed = linkedin.search_jobs(PREFS, "tok")
    assert len(jobs) == 1
    assert billed == 2
    req = route.calls[0].request
    assert req.headers["Authorization"] == "Bearer tok"
    assert json.loads(req.content)["jobTitles"] == ["software engineer"]


@respx.mock
def test_actor_error_is_raised_cleanly():
    respx.post(url__regex=r".*/runs").mock(return_value=httpx.Response(402, text="not enough credit"))
    with pytest.raises(apify.ApifyError, match="402"):
        linkedin.search_jobs(PREFS, "tok")


def test_missing_token_fails_before_any_request():
    with pytest.raises(apify.ApifyError, match="APIFY_TOKEN"):
        linkedin.search_jobs(PREFS, "")


@respx.mock
def test_find_people_filters_by_company_and_location():
    route = mock_run("harvestapi~linkedin-company-employees", [PERSON_ITEM, {}])
    prefs = PeoplePrefs(titles=["Recruiter"], max_items=5)
    people, billed = linkedin.find_people("https://www.linkedin.com/company/acme", prefs, "tok", "Melbourne")
    assert [p.name for p in people] == ["Towhid Rahman"]
    assert billed == 2
    sent = json.loads(route.calls[0].request.content)
    assert sent["companies"] == ["https://www.linkedin.com/company/acme"]
    assert sent["locations"] == ["Melbourne"]
    assert sent["jobTitles"] == ["Recruiter"]


def test_store_upsert_counts_new_and_keeps_score(tmp_path):
    store = Store(tmp_path / "j.db")
    job = linkedin.parse_job(JOB_ITEM)
    assert store.upsert_jobs([job]) == 1
    store.set_score(job.id, 80, "good fit")
    assert store.upsert_jobs([job]) == 0
    row = store.get(job.id)
    assert row["score"] == 80
    assert store.unscored() == []


def test_store_list_includes_unscored_by_default(tmp_path):
    store = Store(tmp_path / "j.db")
    store.upsert_jobs([linkedin.parse_job(JOB_ITEM)])
    assert len(store.top()) == 1
    assert store.top(min_score=50) == []


def test_rank_parses_json_wrapped_in_prose():
    job = {**vars(linkedin.parse_job(JOB_ITEM))}
    reply = 'Here you go:\n[{"id": "4227647589", "score": 140, "reason": "SQL heavy"}, {"bad": 1}]'
    scores = rank.rank([job], "Python dev", lambda system, prompt: reply)
    assert scores == {"4227647589": (100, "SQL heavy")}


def test_rank_survives_garbage_reply():
    job = {**vars(linkedin.parse_job(JOB_ITEM))}
    assert rank.rank([job], "", lambda system, prompt: "sorry, no") == {}


def test_rank_batches_large_lists():
    jobs = [{**vars(linkedin.parse_job(JOB_ITEM)), "id": str(i)} for i in range(rank.BATCH * 2 + 1)]
    calls = []
    rank.rank(jobs, "", lambda system, prompt: calls.append(prompt) or "[]")
    assert len(calls) == 3


def test_rank_skips_bracketed_prose_and_foreign_ids():
    job = {**vars(linkedin.parse_job(JOB_ITEM))}
    reply = 'Score [out of 100]: [{"id": "4227647589", "score": 80, "reason": "ok"}, {"id": "999", "score": 90}]'
    assert rank.rank([job], "", lambda system, prompt: reply) == {"4227647589": (80, "ok")}


def test_refresh_keeps_fields_missing_from_new_item(tmp_path):
    store = Store(tmp_path / "j.db")
    store.upsert_jobs([linkedin.parse_job(JOB_ITEM)])
    partial = linkedin.parse_job({**JOB_ITEM, "descriptionText": None, "salary": None, "applicants": None})
    store.upsert_jobs([partial])
    row = store.get(partial.id)
    assert row["description"] == "Working SQL knowledge..."
    assert row["salary"] == "80,000 - 85,000 USD"
    assert row["applicants"] == 1


def test_same_person_kept_for_each_company(tmp_path):
    store = Store(tmp_path / "j.db")
    store.save_people([linkedin.parse_person(PERSON_ITEM, "https://linkedin.com/company/a")])
    store.save_people([linkedin.parse_person(PERSON_ITEM, "https://linkedin.com/company/b")])
    assert len(store.people_at("https://linkedin.com/company/a")) == 1
    assert len(store.people_at("https://linkedin.com/company/b")) == 1


@respx.mock
def test_network_error_becomes_apify_error():
    respx.post(url__regex=r".*").mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(apify.ApifyError, match="request failed"):
        linkedin.search_jobs(PREFS, "tok")


def test_cli_survives_llm_failure_and_odd_text(tmp_path, monkeypatch):
    from jobbird import __main__ as cli, config

    store = Store(tmp_path / "j.db")
    store.upsert_jobs([linkedin.parse_job({**JOB_ITEM, "title": "Engineer [/b] [Remote]", "postedDate": None})])
    cfg = config.load()
    cfg.profile_path = None
    cfg.taste_path = tmp_path / "taste.md"

    def boom(*a, **k):
        raise RuntimeError("no key")

    monkeypatch.setattr(cli.llm, "complete", boom)
    cli.rank_unscored(cfg, store)
    assert store.unscored()
    cli.cmd_show(cfg, store, type("A", (), {"job_id": "4227647589"})())
    cli.show_jobs(store.top())


@respx.mock
def test_failed_run_raises():
    mock_run("harvestapi~linkedin-job-search", [], status="FAILED")
    with pytest.raises(apify.ApifyError, match="FAILED"):
        linkedin.search_jobs(PREFS, "tok")


def test_missing_score_is_not_saved_as_zero():
    assert rank.parse_scores('[{"id": "1", "reason": "x"}, {"id": "2", "score": 55}]') == {"2": (55, "")}


def test_rank_saves_each_batch_before_the_next_call():
    jobs = [{**vars(linkedin.parse_job(JOB_ITEM)), "id": str(i)} for i in range(rank.BATCH + 1)]
    saved = []

    def ask(system, prompt):
        if saved:
            raise RuntimeError("rate limited")
        return "[" + ",".join(f'{{"id": "{i}", "score": 50}}' for i in range(rank.BATCH)) + "]"

    with pytest.raises(RuntimeError):
        rank.rank(jobs, "", ask, saved.append)
    assert len(saved[0]) == rank.BATCH
