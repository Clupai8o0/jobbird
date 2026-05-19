from __future__ import annotations

from datetime import date, datetime, timezone
from pathlib import Path

from jobbird import store
from jobbird.config import Settings
from jobbird.market_insight import (
    InsightItem,
    MarketInsight,
    compute_keyword_frequency,
)
from jobbird.models import JobPosting, SourceName, VisaStatus


def _settings(tmp_path: Path) -> Settings:
    return Settings(
        vault_path=tmp_path / "vault",
        data_dir=tmp_path / "data",
        logs_dir=tmp_path / "logs",
    )


def _job(title: str, snippet: str = "") -> JobPosting:
    return JobPosting(
        title=title,
        company="Acme",
        location="Melbourne",
        url="https://example.com/x",
        source=SourceName.indeed,
        visa=VisaStatus.unclear,
        snippet=snippet,
    )


def test_keyword_frequency_counts_languages_and_frameworks():
    jobs = [
        _job("Python developer", "experience with django and aws required"),
        _job("Senior Python engineer", "fastapi, postgres, kubernetes"),
        _job(".NET developer", "C# and asp.net core, sql"),
        _job("React frontend engineer", "typescript, next.js, tailwind"),
    ]
    freq = compute_keyword_frequency(jobs)
    assert freq.get("python", 0) >= 2
    assert freq.get(".net", 0) >= 1  # multi-word/dot-bearing token via substring path
    assert freq.get("react", 0) >= 1
    assert freq.get("postgres", 0) >= 1


def test_keyword_frequency_ignores_unknown_words():
    jobs = [_job("the the the the", "lorem ipsum dolor")]
    assert compute_keyword_frequency(jobs) == {}


def test_keyword_frequency_top_n_caps_output():
    snippet = "python java javascript typescript react vue angular svelte node.js django"
    jobs = [_job("dev", snippet) for _ in range(3)]
    freq = compute_keyword_frequency(jobs, top_n=3)
    assert len(freq) == 3
    # All counts must be >= 3 since every job mentioned every term.
    assert all(count >= 3 for count in freq.values())


def test_market_insight_roundtrip_through_store(tmp_path: Path):
    settings = _settings(tmp_path)
    insight = MarketInsight(
        target_date=date(2026, 5, 17),
        generated_at=datetime(2026, 5, 17, 10, 0, tzinfo=timezone.utc),
        role_focus="graduate software engineer",
        location_focus="Melbourne, Australia",
        summary="Market is steady; backend Python and .NET in demand.",
        in_demand_skills=[
            InsightItem(title="Python + FastAPI", detail="...", sources=["https://x"]),
        ],
        hot_companies=[],
        layoff_watch=[],
        learn_next=[],
        locations_trending=[],
        job_keyword_frequency={"python": 4, ".net": 2},
        sources_cited=["https://x"],
    )

    path = store.save_insight(insight, settings=settings)
    assert path.exists()

    loaded = store.load_insight(date(2026, 5, 17), settings=settings)
    assert loaded is not None
    assert loaded.summary.startswith("Market is steady")
    assert loaded.in_demand_skills[0].title == "Python + FastAPI"
    assert loaded.job_keyword_frequency["python"] == 4


def test_latest_insight_picks_most_recent(tmp_path: Path):
    settings = _settings(tmp_path)
    assert store.latest_insight(settings=settings) is None

    base = MarketInsight(
        target_date=date(2026, 5, 10),
        generated_at=datetime(2026, 5, 10, tzinfo=timezone.utc),
        role_focus="r",
        location_focus="l",
        summary="",
    )
    store.save_insight(base, settings=settings)
    store.save_insight(
        base.model_copy(update={"target_date": date(2026, 5, 17)}),
        settings=settings,
    )
    latest = store.latest_insight(settings=settings)
    assert latest is not None
    assert latest.target_date == date(2026, 5, 17)


def test_generate_market_insight_without_api_key_returns_local_fallback(
    tmp_path: Path, monkeypatch
):
    # No credentials anywhere — generator should still produce a usable snapshot
    # using the local keyword-frequency component and an explanatory note.
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    settings = Settings(
        vault_path=tmp_path / "vault",
        data_dir=tmp_path / "data",
        logs_dir=tmp_path / "logs",
        anthropic_api_key=None,
    )
    from jobbird.market_insight import generate_market_insight
    from jobbird.runtime_config import RuntimeConfig

    jobs = [_job("python developer", "django aws postgres")]
    insight = generate_market_insight(
        target_date=date(2026, 5, 17),
        jobs_for_frequency=jobs,
        config=RuntimeConfig(),
        settings=settings,
    )
    assert insight.target_date == date(2026, 5, 17)
    assert "not configured" in insight.notes
    assert insight.job_keyword_frequency.get("python", 0) >= 1
    assert insight.in_demand_skills == []
