'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Sparkles,
  RefreshCw,
  TrendingUp,
  Building2,
  AlertTriangle,
  BookOpen,
  MapPin,
  Loader2,
} from 'lucide-react'
import {
  getLatestMarketInsight,
  refreshMarketInsight,
} from '@/lib/api'
import type { MarketInsight } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'
import SectionHeader from '@/components/ui/SectionHeader'
import InsightCard from './InsightCard'
import InsightAskBox from './InsightAskBox'

export default function MarketInsightView() {
  const [insight, setInsight] = useState<MarketInsight | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const data = await getLatestMarketInsight()
      setInsight(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load insight')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const refresh = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const fresh = await refreshMarketInsight()
      setInsight(fresh)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refresh failed')
    } finally {
      setRefreshing(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size={32} />
      </div>
    )
  }

  // First-time empty state: prompt the user to generate.
  if (!insight) {
    return (
      <div className="p-8 max-w-3xl mx-auto">
        <EmptyState
          icon={<Sparkles size={48} />}
          title="No market insight yet"
          description="Generate one to see what's in demand, who's hiring, and what to study next — tailored to your role targets and location."
          action={
            <button
              onClick={refresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-sm font-medium clay-button disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {refreshing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Researching…
                </>
              ) : (
                <>
                  <Sparkles size={14} />
                  Generate insight
                </>
              )}
            </button>
          }
        />
        {error && (
          <p className="text-center mt-4 text-xs text-accent-red">{error}</p>
        )}
      </div>
    )
  }

  const generatedAt = new Date(insight.generated_at)
  const freqEntries = Object.entries(insight.job_keyword_frequency).slice(0, 12)

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-ink">Market Insight</h1>
          <p className="text-xs text-mute mt-0.5">
            {insight.role_focus} · {insight.location_focus} · generated{' '}
            {generatedAt.toLocaleString()}
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-elevated text-sm text-ink hover:bg-surface-card transition-colors border border-hairline disabled:opacity-50"
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
          {refreshing ? 'Researching…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="mb-4 bg-accent-red-soft border border-accent-red text-accent-red px-4 py-3 rounded-md text-sm">
          {error}
        </div>
      )}

      {insight.notes && (
        <div className="mb-4 bg-surface-soft border border-hairline px-4 py-3 rounded-md text-xs text-mute">
          {insight.notes}
        </div>
      )}

      {/* Summary */}
      {insight.summary && (
        <div
          className="mb-6 p-4 bg-surface rounded-lg border border-hairline"
          style={{ borderLeft: '3px solid var(--brand-pink)' }}
        >
          <p className="text-xs text-accent-yellow font-semibold uppercase tracking-widest mb-1">
            The Read
          </p>
          <p className="text-sm text-ink leading-relaxed">{insight.summary}</p>
        </div>
      )}

      {/* Section cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <InsightCard
          title="In-Demand Skills"
          icon={<TrendingUp size={14} strokeWidth={2.25} />}
          accent="var(--brand-mint)"
          items={insight.in_demand_skills}
          emptyHint="No strong skill signals found."
        />
        <InsightCard
          title="Hot Companies"
          icon={<Building2 size={14} strokeWidth={2.25} />}
          accent="var(--brand-peach)"
          items={insight.hot_companies}
          emptyHint="No notable hiring activity found."
        />
        <InsightCard
          title="Layoff Watch"
          icon={<AlertTriangle size={14} strokeWidth={2.25} />}
          accent="var(--brand-coral)"
          items={insight.layoff_watch}
          emptyHint="No relevant layoffs surfaced."
        />
        <InsightCard
          title="Learn Next"
          icon={<BookOpen size={14} strokeWidth={2.25} />}
          accent="var(--brand-lavender)"
          items={insight.learn_next}
          emptyHint="No specific study recommendations."
        />
        <InsightCard
          title="Locations Trending"
          icon={<MapPin size={14} strokeWidth={2.25} />}
          accent="var(--brand-ochre)"
          items={insight.locations_trending}
          emptyHint="No location trends surfaced."
        />

        {/* Frequency table — local signal, no LLM needed */}
        <div className="bg-surface border border-hairline rounded-lg p-4">
          <SectionHeader>From Your Scraped Postings</SectionHeader>
          {freqEntries.length === 0 ? (
            <p className="text-xs text-ash italic py-6 text-center">
              Run the pipeline to see which keywords show up in your job feed.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {freqEntries.map(([term, count]) => (
                <li
                  key={term}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-body font-mono">{term}</span>
                  <span className="text-ash">×{count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Ad-hoc question */}
      <InsightAskBox />

      {/* All cited sources at the bottom for transparency */}
      {insight.sources_cited.length > 0 && (
        <div className="mt-6">
          <SectionHeader>Sources cited ({insight.sources_cited.length})</SectionHeader>
          <div className="flex flex-wrap gap-2">
            {insight.sources_cited.map((src, i) => {
              let host = src
              try {
                host = new URL(src).hostname.replace(/^www\./, '')
              } catch {
                /* ignore */
              }
              return (
                <a
                  key={i}
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] px-2 py-1 rounded bg-surface-soft border border-hairline text-mute hover:text-body transition-colors"
                >
                  {host}
                </a>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
