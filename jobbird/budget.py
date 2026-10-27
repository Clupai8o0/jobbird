"""Monthly Apify budget: refuse a paid run that could go over it, warn as it gets close."""

from __future__ import annotations

from datetime import datetime, timezone

from jobbird.config import BudgetPrefs
from jobbird.store import Store


class OverBudget(RuntimeError):
    pass


def month_start(now: datetime | None = None) -> str:
    now = now or datetime.now(timezone.utc)
    return now.astimezone(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat(
        timespec="seconds"
    )


def check(store: Store, prefs: BudgetPrefs, max_cost: float) -> str:
    """Raise OverBudget if a run costing up to ``max_cost`` could pass the cap; return a warning or ""."""
    spent = store.spent_since(month_start())
    if spent + max_cost > prefs.monthly_usd:
        raise OverBudget(
            f"This run could cost up to ${max_cost:.2f}; ${spent:.2f} of the ${prefs.monthly_usd:.2f} monthly budget "
            "is spent. Raise [budget] monthly_usd in jobbird.toml or wait for next month."
        )
    if spent + max_cost >= prefs.warn_at * prefs.monthly_usd:
        return f"Budget: ${spent:.2f} of ${prefs.monthly_usd:.2f} spent this month before this run."
    return ""
