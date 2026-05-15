'use client'

import { useMemo, useState } from 'react'
import { ListChecks, ExternalLink, Trash2, Wand2 } from 'lucide-react'
import {
  getTracker,
  updateApplication,
  deleteApplication,
  runTrackerIntegrity,
} from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationStatus,
} from '@/lib/types'
import ScoreBadge from '@/components/ui/ScoreBadge'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'

type StatusFilter = 'all' | ApplicationStatus
type SortKey = 'Updated' | 'Score' | 'Company'

const STATUS_STYLE: Record<ApplicationStatus, string> = {
  saved: 'bg-surface-card text-ash',
  applied: 'bg-accent-blue-soft text-accent-blue',
  interview: 'bg-accent-yellow-soft text-accent-yellow',
  offer: 'bg-accent-green-soft text-accent-green',
  rejected: 'bg-accent-red-soft text-accent-red',
  withdrawn: 'bg-surface-card text-ash',
}

function ApplicationCard({
  app,
  onChanged,
}: {
  app: Application
  onChanged: () => void
}) {
  const [notes, setNotes] = useState(app.notes)
  const [busy, setBusy] = useState(false)

  async function changeStatus(status: ApplicationStatus) {
    setBusy(true)
    try {
      await updateApplication(app.id, { status })
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function saveNotes() {
    if (notes === app.notes) return
    setBusy(true)
    try {
      await updateApplication(app.id, { notes })
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm(`Remove ${app.company} — ${app.title} from the tracker?`)) return
    setBusy(true)
    try {
      await deleteApplication(app.id)
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={`bg-surface border border-hairline rounded-lg p-4 transition-opacity ${
        busy ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="mb-2">
            <p className="text-sm font-semibold text-ink">{app.company}</p>
            <p className="text-sm text-body">{app.title}</p>
          </div>

          <div className="flex items-center gap-3 text-xs text-mute mb-2 flex-wrap">
            <span>added {app.created_at.slice(0, 10)}</span>
            {app.location && <span>{app.location}</span>}
            {app.source && (
              <span className="bg-surface-card px-2 py-0.5 rounded text-ash">
                {app.source}
              </span>
            )}
            <ScoreBadge score={app.score} />
          </div>

          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={saveNotes}
            placeholder="Notes — interview dates, contacts, next step…"
            rows={2}
            className="w-full bg-surface-elevated border border-hairline rounded-md px-2 py-1.5 text-xs text-body resize-y focus:outline-none focus:border-hairline-strong"
          />

          {app.history.length > 1 && (
            <p className="mt-1.5 text-[11px] text-ash">
              {app.history
                .map((h) => h.status)
                .join(' → ')}
            </p>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-col items-end gap-2 flex-shrink-0">
          <select
            value={app.status}
            disabled={busy}
            onChange={(e) => changeStatus(e.target.value as ApplicationStatus)}
            className={`text-xs font-medium rounded px-2 py-1 border-0 focus:outline-none cursor-pointer ${
              STATUS_STYLE[app.status]
            }`}
          >
            {APPLICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <a
            href={app.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-elevated text-xs text-ink hover:bg-surface-card transition-colors border border-hairline"
          >
            <ExternalLink size={11} />
            View
          </a>

          <button
            onClick={remove}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-mute hover:text-accent-red transition-colors border border-hairline"
          >
            <Trash2 size={11} />
            Remove
          </button>
        </div>
      </div>
    </div>
  )
}

export default function TrackerPage() {
  const { data, loading, error, reload } = useApiData(getTracker)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sort, setSort] = useState<SortKey>('Updated')
  const [integrityMsg, setIntegrityMsg] = useState<string | null>(null)

  const applications = useMemo(() => data?.applications ?? [], [data])
  const counts = data?.counts ?? {}

  const visible = useMemo(() => {
    let list = [...applications]
    if (statusFilter !== 'all') {
      list = list.filter((a) => a.status === statusFilter)
    }
    if (sort === 'Updated')
      list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    if (sort === 'Score') list.sort((a, b) => b.score - a.score)
    if (sort === 'Company')
      list.sort((a, b) => a.company.localeCompare(b.company))
    return list
  }, [applications, statusFilter, sort])

  async function handleIntegrity() {
    setIntegrityMsg(null)
    const r = await runTrackerIntegrity()
    setIntegrityMsg(
      `${r.total_before} → ${r.total_after} · ${r.duplicates_merged} merged · ` +
        `${r.statuses_normalized} normalized · ${r.unrepairable_skipped} dropped`
    )
    await reload(true)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size={32} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<ListChecks size={48} />}
          title="Could not load the tracker"
          description={error}
        />
      </div>
    )
  }

  const tabs: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    ...APPLICATION_STATUSES.map((s) => ({ key: s as StatusFilter, label: s })),
  ]

  return (
    <div className="p-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-semibold text-ink">
          Tracker
          <span className="ml-2 text-sm font-normal text-mute">
            ({counts.open ?? 0} open / {counts.total ?? 0} total)
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <button
            onClick={handleIntegrity}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-surface-elevated text-xs text-ink hover:bg-surface-card transition-colors border border-hairline"
            title="Dedup + normalize the pipeline"
          >
            <Wand2 size={12} />
            Clean up
          </button>
          <span className="text-xs text-ash">Sort:</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="bg-surface-elevated border border-hairline text-ink rounded-md px-2 py-1 text-xs focus:outline-none focus:border-hairline-strong"
          >
            <option value="Updated">Updated</option>
            <option value="Score">Score</option>
            <option value="Company">Company</option>
          </select>
        </div>
      </div>

      {integrityMsg && (
        <p className="mb-3 text-xs text-accent-green">{integrityMsg}</p>
      )}

      {/* Status tabs */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {tabs.map((t) => {
          const n = t.key === 'all' ? counts.total ?? 0 : counts[t.key] ?? 0
          return (
            <button
              key={t.key}
              onClick={() => setStatusFilter(t.key)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                statusFilter === t.key
                  ? 'bg-surface-elevated text-ink'
                  : 'text-mute hover:text-body'
              }`}
            >
              {t.label}
              <span className="ml-1.5 text-ash">{n}</span>
            </button>
          )
        })}
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <EmptyState
          icon={<ListChecks size={48} />}
          title={
            applications.length === 0
              ? 'Nothing tracked yet'
              : 'No applications match this filter'
          }
          description={
            applications.length === 0
              ? 'Track a role from the Jobs page to start your pipeline.'
              : 'Try a different status tab.'
          }
        />
      ) : (
        <div className="space-y-2">
          {visible.map((app) => (
            <ApplicationCard
              key={app.id}
              app={app}
              onChanged={() => reload(true)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
