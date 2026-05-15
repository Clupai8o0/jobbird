from __future__ import annotations

import abc

import structlog

from jobbird.models import SourceName, SourceResult


log = structlog.get_logger(__name__)


class Source(abc.ABC):
    """A single job/event/hackathon data source.

    Implementations must be tolerant of upstream failure: if anything goes
    wrong they should return a SourceResult with ok=False and an error string,
    not raise. The pipeline is failure-tolerant by design (constraint #8).
    """

    name: SourceName

    @abc.abstractmethod
    async def fetch(self) -> SourceResult: ...

    async def safe_fetch(self) -> SourceResult:
        try:
            result = await self.fetch()
        except Exception as exc:  # noqa: BLE001 — failure-tolerant by design
            log.warning("source.failed", source=self.name.value, error=str(exc))
            return SourceResult(name=self.name, ok=False, error=f"{type(exc).__name__}: {exc}")
        return result
