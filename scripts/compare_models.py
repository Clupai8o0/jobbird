"""Compare LLMs on jobbird's two LLM jobs: tailoring a CV and ranking jobs. Costs real API money (about $3).

    uv run python scripts/compare_models.py [cv|rank|all] [arm,arm,...]

CV test: each model tailors a CV for the same jobs; code counts broken truth rules, then Opus 5.5 at high effort
judges the CVs for each job blind (shuffled, labelled A-E) for fit, truth and writing.
Rank test: each model scores jobs the owner already said yes or no to; a good ranker scores the yeses higher.
Results go to data/model-test/.
"""

from __future__ import annotations

import json
import os
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

from jobbird import config, llm, rank, tailor, taste
from jobbird.store import Store

ARMS = {  # name: (model, effort); "" is the model's default effort
    "haiku-5.5": ("claude-haiku-5-5", ""),
    "sonnet-5.5-low": ("claude-sonnet-5-5", "low"),
    "opus-5.5-low": ("claude-opus-5-5", "low"),
    "opus-5.5-medium": ("claude-opus-5-5", ""),
    "fable-5.1-low": ("claude-fable-5-1", "low"),
}
PRICES = {  # $ per million tokens: input, output (thinking is billed as output)
    "claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-5": (2.0, 10.0),
    "claude-opus-5-5": (4.0, 20.0), "claude-fable-5-1": (10.0, 50.0),
}
CV_JOBS = ["4462553046", "4469858823", "4372872484", "4474228594", "4477696970"]
JUDGE = ("claude-opus-5-5", "high")
OUT = config.ROOT / "data" / "model-test"
TAG = os.environ.get("TAG", "")  # e.g. TAG=-v2 keeps an earlier run's results

JUDGE_SYSTEM = """You review CVs written for one job. All were made from the same SOURCE CV and FACTS, which are true.
Score each CV from 1 to 10 on:
- fit: how well it makes the case for this job from the true facts (choice, order, emphasis)
- truth: 10 if every claim is supported by the source; take points off for each claim that is stronger than the
  source, mixes up facts, or is not in it at all (list them in "untrue")
- writing: clear, specific, easy to scan, no filler
Reply with only JSON: {"A": {"fit": 0, "truth": 0, "writing": 0, "untrue": ["..."], "note": "one line"}, ...,
"ranking": ["best label first"]}"""


def cost(model: str, meter: dict) -> float:
    pin, pout = PRICES[model]
    return (meter.get("input_tokens", 0) * pin + meter.get("output_tokens", 0) * pout) / 1e6


def asker(cfg: config.Config, arm: str, meter: dict, max_tokens: int = tailor.MAX_TOKENS):
    model, effort = ARMS[arm] if arm in ARMS else JUDGE
    prefs = replace(cfg.llm, provider="anthropic", model=model, effort=effort)

    def ask(system: str, prompt: str) -> str:
        try:
            return llm.complete(system, prompt, prefs, max_tokens, meter)
        except Exception as exc:  # one failed call shouldn't sink the whole test
            meter["errors"] = meter.get("errors", 0) + 1
            print(f"  {arm}: {type(exc).__name__}: {exc}")
            return ""

    return ask


def run_cv(cfg: config.Config, store: Store) -> dict:
    master, facts = cfg.profile_text(), tailor.load_facts(cfg.facts_path)
    jobs = {jid: dict(store.get(jid)) for jid in CV_JOBS}

    def one(jid: str, arm: str) -> dict:
        meter: dict = {}
        start = time.time()
        try:
            draft = tailor.tailor(jobs[jid], master, facts, asker(cfg, arm, meter))
        except tailor.TailorError as exc:
            return {"job": jid, "arm": arm, "failed": str(exc), "usd": cost(ARMS[arm][0], meter)}
        secs = time.time() - start
        paths = tailor.save(draft, jobs[jid], OUT / f"cv{TAG}" / jid, ARMS[arm][0], stem=arm)
        return {"job": jid, "arm": arm, "secs": round(secs, 1), "usd": cost(ARMS[arm][0], meter),
                "attempts": draft.attempts, "first_problems": len(draft.first_problems),
                "removed": len(draft.removed), "pages": tailor.pages(paths["pdf"]) if "pdf" in paths else None,
                "md": paths["md"].read_text(), "problems": draft.first_problems}

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(lambda a: one(*a), [(j, a) for j in CV_JOBS for a in ARMS]))
    print(f"CVs done: {sum(r.get('usd', 0) for r in results):.2f} USD")

    def judge(jid: str) -> dict:
        mine = [r for r in results if r["job"] == jid and "md" in r]
        random.Random(int(jid)).shuffle(mine)
        labels = dict(zip("ABCDEFG", mine))
        job = jobs[jid]
        prompt = "\n".join([f"# Job: {job['title']} at {job['company']}", job["description"] or "", "",
                            "# SOURCE CV", master, "", "# FACTS", facts, ""]
                           + [f"# CV {label}\n{r['md']}" for label, r in labels.items()])
        meter: dict = {}
        verdict = llm.first_json(asker(cfg, "judge", meter)(JUDGE_SYSTEM, prompt), dict) or {}
        for label, r in labels.items():
            r["judge"] = verdict.get(label, {})
            ranking = verdict.get("ranking") or []
            r["judge_rank"] = ranking.index(label) + 1 if label in ranking else None
        return {"job": jid, "usd": cost(JUDGE[0], meter)}

    with ThreadPoolExecutor(max_workers=5) as pool:
        judged = list(pool.map(judge, CV_JOBS))
    print(f"Judging done: {sum(j['usd'] for j in judged):.2f} USD")
    return {"results": results, "judge_usd": sum(j["usd"] for j in judged)}


def auc(yes: list[int], no: list[int]) -> float:
    """Chance a random yes job scores above a random no job (ties count half)."""
    pairs = [(y > n) + 0.5 * (y == n) for y in yes for n in no]
    return sum(pairs) / len(pairs) if pairs else 0.0


def run_rank(cfg: config.Config, store: Store) -> dict:
    rows = store.db.execute(
        "SELECT j.*, d.verdict FROM jobs j JOIN decisions d ON d.job_id = j.id "
        "WHERE d.id IN (SELECT MAX(id) FROM decisions GROUP BY job_id)").fetchall()
    yes = [dict(r) for r in rows if r["verdict"] == "yes"]
    no = [dict(r) for r in rows if r["verdict"] == "no"]
    sample = random.Random(7).sample(yes, min(len(yes), len(no))) + no
    random.Random(8).shuffle(sample)
    labels = {r["id"]: r["verdict"] for r in sample}
    profile, note = cfg.profile_text(), taste.load(cfg.taste_path)

    def one(arm: str) -> dict:
        meter: dict = {}
        start = time.time()
        scores = rank.rank(sample, profile, asker(cfg, arm, meter), None, note, cfg.availability)
        ys = [scores[j][0] for j, v in labels.items() if v == "yes" and j in scores]
        ns = [scores[j][0] for j, v in labels.items() if v == "no" and j in scores]
        return {"arm": arm, "secs": round(time.time() - start, 1), "usd": cost(ARMS[arm][0], meter),
                "scored": len(scores), "of": len(sample), "auc": round(auc(ys, ns), 3),
                "mean_yes": round(sum(ys) / len(ys), 1) if ys else None,
                "mean_no": round(sum(ns) / len(ns), 1) if ns else None,
                "yes_hidden": sum(s < 11 for s in ys), "no_shown": sum(s >= 11 for s in ns),
                "scores": {j: s for j, s in scores.items()}}

    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(one, ARMS))
    print(f"Ranking done: {sum(r['usd'] for r in results):.2f} USD")
    return {"results": results, "labels": labels}


def main() -> int:
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    if len(sys.argv) > 2:  # e.g. haiku-5.5,opus-5.5-low: run only these
        for arm in set(ARMS) - set(sys.argv[2].split(",")):
            del ARMS[arm]
    cfg = config.load()
    store = Store(cfg.db_path)
    OUT.mkdir(parents=True, exist_ok=True)
    if which in ("cv", "all"):
        (OUT / f"cv{TAG}.json").write_text(json.dumps(run_cv(cfg, store), indent=1, default=str))
    if which in ("rank", "all"):
        (OUT / f"rank{TAG}.json").write_text(json.dumps(run_rank(cfg, store), indent=1, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
