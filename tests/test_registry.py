from __future__ import annotations

import pytest

from jobbird.models import SourceName
from jobbird.sources import available_sources, create_source, create_sources
from jobbird.sources.base import Source
from jobbird.sources.indeed import IndeedSource
from jobbird.sources.registry import register


def test_every_source_name_is_registered():
    assert set(available_sources()) == set(SourceName)


def test_create_source_returns_matching_instance():
    src = create_source(SourceName.indeed)
    assert isinstance(src, IndeedSource)
    assert isinstance(src, Source)
    assert src.name is SourceName.indeed


def test_create_sources_preserves_order():
    names = [SourceName.seek, SourceName.indeed]
    sources = create_sources(names)
    assert [s.name for s in sources] == names


def test_double_registration_raises():
    with pytest.raises(ValueError, match="already registered"):
        register(IndeedSource)
