"""Registry mapping each :class:`~jobbird.models.SourceName` to its Source class.

Sources self-register with the ``@register`` decorator, so adding a source is a
one-line change in that source's own module — there is no central list to keep
in sync. Importing :mod:`jobbird.sources` triggers registration of every
built-in source.
"""

from __future__ import annotations

import inspect
from typing import Any, Iterable, Mapping, TypeVar

from jobbird.models import SourceName
from jobbird.sources.base import Source

_REGISTRY: dict[SourceName, type[Source]] = {}

_T = TypeVar("_T", bound=Source)


def register(cls: type[_T]) -> type[_T]:
    """Class decorator — registers a Source under its ``name`` attribute."""
    name = cls.name
    if name in _REGISTRY:
        raise ValueError(f"Source {name.value!r} is already registered")
    _REGISTRY[name] = cls
    return cls


def available_sources() -> list[SourceName]:
    """Registered source names, in :class:`SourceName` enum order."""
    return [s for s in SourceName if s in _REGISTRY]


def _filter_kwargs(cls: type[Source], kwargs: Mapping[str, Any]) -> dict[str, Any]:
    """Drop kwargs the source's ``__init__`` doesn't accept.

    The pipeline passes a single bag of config-derived kwargs (queries,
    internship flags, hackathon keywords, …); each source only opts into the
    ones it knows about. This keeps source signatures small without forcing the
    pipeline to know which source wants what.
    """
    sig = inspect.signature(cls.__init__)
    accepted = {
        p.name
        for p in sig.parameters.values()
        if p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)
    }
    return {k: v for k, v in kwargs.items() if k in accepted}


def create_source(name: SourceName, **kwargs: Any) -> Source:
    try:
        cls = _REGISTRY[name]
    except KeyError:
        raise KeyError(f"No source registered for {name.value!r}") from None
    return cls(**_filter_kwargs(cls, kwargs))


def create_sources(
    names: Iterable[SourceName],
    *,
    kwargs_by_name: Mapping[SourceName, Mapping[str, Any]] | None = None,
) -> list[Source]:
    """Instantiate every source by name.

    ``kwargs_by_name`` lets the pipeline pass per-source overrides (e.g.
    ``{SourceName.seek: {"queries": [...]}}``); anything not listed gets
    constructed with defaults. Unknown kwargs for a given source are silently
    dropped via :func:`_filter_kwargs`.
    """
    overrides = kwargs_by_name or {}
    return [create_source(n, **overrides.get(n, {})) for n in names]
