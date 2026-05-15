"""Job/event/hackathon data sources.

Importing this package imports every built-in source module, which registers
each one with :mod:`jobbird.sources.registry` via the ``@register`` decorator.
"""

from jobbird.sources import (  # noqa: F401 — imported for registration side effects
    deakin_talent,
    devpost,
    employer_pages,
    eventbrite,
    gradconnection,
    indeed,
    linkedin,
    luma,
    meetup,
    seek,
)
from jobbird.sources.registry import (
    available_sources,
    create_source,
    create_sources,
)

__all__ = ["available_sources", "create_source", "create_sources"]
