/**
 * Feature switchboard — the single place that decides what the dashboard shows.
 *
 * jobbird grew a lot of surfaces (dashboard, events, tracker, insights, chat,
 * history, run, sources, parameters) and it became overwhelming. We're
 * stripping it back to ONE job: browse the Deakin Talent feed. Everything else
 * stays in the codebase but is switched off here so we can re-introduce
 * features ONE AT A TIME and actually test each in isolation.
 *
 * To bring a feature back: flip its flag to `true`. That's the only edit needed
 * — the Sidebar reads straight from this object. Hidden pages still work by
 * direct URL (e.g. /tracker), so you can test one before re-linking it.
 *
 * Rollout order lives in /docs/roadmap.md.
 *
 * (Onboarding isn't listed here — it has no sidebar entry and is reached via the
 * first-run redirect in OnboardingRedirect.tsx.)
 */
export const features = {
  jobs: true, // core — always on
  dashboard: false, // brief summary landing page
  tracker: false, // application pipeline (saved → applied → …)
  events: false, // meetups / hackathons
  sources: false, // toggle scraper sources — hidden so scope can't widen by accident
  parameters: false, // scoring weights + filter rules
  history: false, // past pipeline runs
  run: false, // trigger a run from the UI (CLI `uv run python -m jobbird` still works)
  chat: false, // AI assistant
  insights: false, // AI market insight
} as const;

export type FeatureName = keyof typeof features;

/**
 * Job sources surfaced in the feed. We start with Deakin Talent ONLY.
 * Strings must match `JobPosting.source` values from the scrapers
 * (see jobbird/models.py SourceName — Deakin is "deakin_talent").
 *
 * This is the *display* scope. The scraper-level switch lives in
 * runtime_config.json (`sources_enabled`) and controls what actually gets
 * fetched. Keep the two in sync when adding a source.
 */
export const ACTIVE_SOURCES: readonly string[] = ['deakin_talent'];
