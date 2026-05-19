from __future__ import annotations

from pathlib import Path

from jobbird.models import SourceName
from jobbird.runtime_config import (
    DeakinTalentOptions,
    FilterRules,
    RuntimeConfig,
    ScoringWeights,
    SourceOptions,
)


def test_defaults_cover_every_source():
    config = RuntimeConfig()
    # Every SourceName is represented…
    assert set(config.sources_enabled) == {s.value for s in SourceName}
    # …and every source is on by default *except* LinkedIn, which requires a
    # cookie + an explicit opt-in (see jobbird/sources/linkedin.py).
    off = {k for k, v in config.sources_enabled.items() if not v}
    assert off == {"linkedin"}
    # Enabled-list omits the default-off source.
    expected = [s.value for s in SourceName if s.value != "linkedin"]
    assert config.enabled_source_names() == expected


def test_save_load_round_trip(tmp_path: Path):
    path = tmp_path / "runtime_config.json"
    config = RuntimeConfig()
    config.scoring_weights.grad_title = 99
    config.filter_rules.blocked_titles = ["only this"]
    config.sources_enabled["meetup"] = False
    config.save(path)

    reloaded = RuntimeConfig.load(path)
    assert reloaded.scoring_weights.grad_title == 99
    assert reloaded.filter_rules.blocked_titles == ["only this"]
    assert reloaded.sources_enabled["meetup"] is False


def test_partial_file_fills_defaults(tmp_path: Path):
    # A file with only scoring_weights should still produce a complete config.
    path = tmp_path / "runtime_config.json"
    path.write_text('{"scoring_weights": {"grad_title": 5}}')
    config = RuntimeConfig.load(path)
    assert config.scoring_weights.grad_title == 5
    assert config.scoring_weights.target_employer == ScoringWeights().target_employer
    assert config.filter_rules.blocked_titles == FilterRules().blocked_titles
    assert set(config.sources_enabled) == {s.value for s in SourceName}


def test_corrupt_file_falls_back_to_defaults(tmp_path: Path):
    path = tmp_path / "runtime_config.json"
    path.write_text("{ not json")
    assert RuntimeConfig.load(path).model_dump() == RuntimeConfig().model_dump()


def test_source_reconciliation_backfills_and_drops(tmp_path: Path):
    path = tmp_path / "runtime_config.json"
    # 'seek' missing (should backfill True), 'legacy_source' unknown (should drop).
    path.write_text('{"sources_enabled": {"indeed": false, "legacy_source": true}}')
    config = RuntimeConfig.load(path)
    assert config.sources_enabled["indeed"] is False
    assert config.sources_enabled["seek"] is True
    assert "legacy_source" not in config.sources_enabled
    assert set(config.sources_enabled) == {s.value for s in SourceName}


def test_enabled_source_names_respects_toggles():
    config = RuntimeConfig()
    config.sources_enabled["indeed"] = False
    config.sources_enabled["meetup"] = False
    enabled = config.enabled_source_names()
    assert "indeed" not in enabled and "meetup" not in enabled
    assert "seek" in enabled


def test_source_options_default_deakin_categories():
    # Jobs + internships ship enabled out-of-the-box; student-jobs is scaffolded
    # off because the section hasn't launched on DeakinTalent yet.
    opts = SourceOptions().deakin_talent
    assert opts.scrape_jobs is True
    assert opts.scrape_internships is True
    assert opts.scrape_student_jobs is False


def test_source_options_round_trip(tmp_path: Path):
    path = tmp_path / "runtime_config.json"
    config = RuntimeConfig()
    config.source_options.deakin_talent.scrape_student_jobs = True
    config.source_options.deakin_talent.internships_query = "?searchType=internship"
    config.save(path)

    reloaded = RuntimeConfig.load(path)
    dt = reloaded.source_options.deakin_talent
    assert dt.scrape_student_jobs is True
    assert dt.internships_query == "?searchType=internship"
    # Defaults still present for fields we didn't touch.
    assert dt.jobs_query == DeakinTalentOptions().jobs_query


def test_partial_file_fills_source_options(tmp_path: Path):
    # A file with no source_options block should still produce defaults.
    path = tmp_path / "runtime_config.json"
    path.write_text("{}")
    config = RuntimeConfig.load(path)
    assert config.source_options.deakin_talent == DeakinTalentOptions()
