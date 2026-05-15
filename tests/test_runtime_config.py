from __future__ import annotations

from pathlib import Path

from jobbird.models import SourceName
from jobbird.runtime_config import FilterRules, RuntimeConfig, ScoringWeights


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
