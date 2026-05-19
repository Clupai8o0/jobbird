'use client'

import { useState } from 'react'
import {
  RefreshCw,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  WifiOff,
} from 'lucide-react'
import { getLatestBrief } from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import type { Job } from '@/lib/types'
import StatCard from '@/components/ui/StatCard'
import ScoreBadge from '@/components/ui/ScoreBadge'
import VisaBadge from '@/components/ui/VisaBadge'
import Badge from '@/components/ui/Badge'
import SectionHeader from '@/components/ui/SectionHeader'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'
import EventCard from '@/components/cards/EventCard'
import HackathonCard from '@/components/cards/HackathonCard'

function JobRow({ job, rank }: { job: Job; rank: number }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="border-b border-hairline last:border-0 anim-fade-up">
      <div
        className="flex items-center gap-3 px-4 py-3 hover:bg-surface-card transition-colors duration-150 cursor-pointer press"
        onClick={() => setExpanded((e) => !e)}
      >
        {/* Rank */}
        <span className="text-xs font-mono text-mute w-6 text-right flex-shrink-0">
          #{rank}
        </span>

        {/* Company + Title */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-ink truncate">{job.company}</p>
          <p className="text-xs text-mute truncate">{job.title}</p>
        </div>

        {/* Badges */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <ScoreBadge score={job.score} />
          <VisaBadge status={job.visa_status} />
          {job.remote_friendly && <Badge variant="green">Remote</Badge>}
          <Badge variant="mute">{job.source}</Badge>
          <a
            href={job.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-ash hover:text-body transition-colors"
          >
            <ExternalLink size={13} />
          </a>
          {expanded ? (
            <ChevronUp size={13} className="text-ash" />
          ) : (
            <ChevronDown size={13} className="text-ash" />
          )}
        </div>
      </div>

      {expanded && job.why && (
        <div className="px-4 pb-3 pt-1 ml-9">
          <p className="text-xs text-mute italic leading-relaxed">{job.why}</p>
        </div>
      )}
    </div>
  )
}

export default function DashboardPage() {
  const { data: brief, loading, error, refreshing, reload } = useApiData(getLatestBrief)

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size={32} />
      </div>
    )
  }

  if (error || !brief) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<WifiOff size={48} />}
          title="Could not load brief"
          description={error || 'No brief data available'}
        />
      </div>
    )
  }

  const formatRuntime = (s: number) => {
    if (s < 60) return `${s.toFixed(1)}s`
    return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`
  }

  const filterRate =
    brief.roles_found > 0
      ? Math.round((brief.roles_after_filter / brief.roles_found) * 100)
      : 0

  return (
    <div className="p-6 max-w-5xl">
      {/* Hero Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-ink">{brief.date}</h1>
          <p className="text-xs text-mute mt-0.5">
            Generated {new Date(brief.generated_at).toLocaleTimeString()}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-surface-card text-mute border border-hairline">
            {formatRuntime(brief.runtime_seconds)}
          </span>
          <button
            onClick={() => reload(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-elevated text-sm text-ink hover:bg-surface-card transition-colors border border-hairline disabled:opacity-50"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-4 gap-3 mb-6">
        <StatCard label="Jobs Found" value={brief.roles_found} />
        <StatCard
          label="After Filter"
          value={brief.roles_after_filter}
          sub={`${filterRate}% pass rate`}
        />
        <StatCard
          label="Sources Run"
          value={`${brief.sources_run.length}/${brief.sources_run.length + brief.sources_failed.length}`}
          sub={
            brief.sources_failed.length > 0
              ? `${brief.sources_failed.length} failed`
              : 'All OK'
          }
        />
        <StatCard
          label="Runtime"
          value={formatRuntime(brief.runtime_seconds)}
        />
      </div>

      {/* Today's Action */}
      {brief.today_action && (
        <div
          className="mb-6 p-4 bg-surface rounded-lg border border-hairline"
          style={{ borderLeft: '3px solid var(--brand-ochre)' }}
        >
          <p className="text-xs text-accent-yellow font-semibold uppercase tracking-widest mb-1">
            Today&apos;s Action
          </p>
          <p className="text-sm text-ink leading-relaxed">{brief.today_action}</p>
        </div>
      )}

      {/* Top Roles */}
      {brief.top_roles.length > 0 && (
        <div className="mb-6">
          <SectionHeader>Top Roles</SectionHeader>
          <div className="bg-surface border border-hairline rounded-lg overflow-hidden">
            {brief.top_roles.map((job, idx) => (
              <JobRow key={idx} job={job} rank={idx + 1} />
            ))}
          </div>
        </div>
      )}

      {/* Events + Hackathons */}
      <div className="grid grid-cols-2 gap-4 mb-6">
        {/* Events */}
        <div className="bg-surface border border-hairline rounded-lg p-4">
          <SectionHeader>Events ({brief.events.length})</SectionHeader>
          {brief.events.length === 0 ? (
            <p className="text-xs text-ash py-4 text-center">No events</p>
          ) : (
            <div className="space-y-3">
              {brief.events.slice(0, 5).map((ev, i) => (
                <EventCard key={i} event={ev} />
              ))}
            </div>
          )}
        </div>

        {/* Hackathons */}
        <div className="bg-surface border border-hairline rounded-lg p-4">
          <SectionHeader>Hackathons ({brief.hackathons.length})</SectionHeader>
          {brief.hackathons.length === 0 ? (
            <p className="text-xs text-ash py-4 text-center">No hackathons</p>
          ) : (
            <div className="space-y-3">
              {brief.hackathons.slice(0, 5).map((hk, i) => (
                <HackathonCard key={i} hackathon={hk} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* LinkedIn Search */}
      {brief.linkedin_search && (
        <div className="bg-surface border border-hairline rounded-lg p-4">
          <SectionHeader className="mb-2">LinkedIn Search</SectionHeader>
          <div className="flex items-center gap-3">
            <p className="text-sm text-body flex-1 font-mono leading-relaxed">
              {brief.linkedin_search}
            </p>
            <a
              href={`https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(
                brief.linkedin_search
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-elevated text-xs text-ink hover:bg-surface-card transition-colors border border-hairline flex-shrink-0"
            >
              <ExternalLink size={12} />
              Open LinkedIn
            </a>
          </div>
        </div>
      )}
    </div>
  )
}
