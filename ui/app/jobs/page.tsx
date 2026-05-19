'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, ExternalLink, Briefcase, Plus, Check } from 'lucide-react'
import { getLatestBrief, trackJob } from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import type { Job } from '@/lib/types'
import ScoreBadge from '@/components/ui/ScoreBadge'
import VisaBadge from '@/components/ui/VisaBadge'
import Badge from '@/components/ui/Badge'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'
import PillTab from '@/components/ui/PillTab'

type Filter = 'All' | 'High Score' | 'Visa Friendly' | 'Remote' | string
type SortKey = 'Score' | 'Company' | 'Posted'
type View = 'Top' | 'All'

interface SortableJobCardProps {
  job: Job
  rank: number
  isDragging?: boolean
}

function SortableJobCard({ job, rank }: SortableJobCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: `${rank}-${job.company}-${job.title}` })

  const [tracked, setTracked] = useState(false)
  const [tracking, setTracking] = useState(false)

  async function track() {
    setTracking(true)
    try {
      await trackJob({
        company: job.company,
        title: job.title,
        url: job.url,
        location: job.location,
        source: job.source,
        score: job.score,
        visa_status: job.visa_status,
      })
      setTracked(true)
    } catch {
      // surfaced by the tracker page; keep the card quiet on failure
    } finally {
      setTracking(false)
    }
  }

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : undefined,
    scale: isDragging ? '1.01' : '1',
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bg-surface border rounded-lg p-4 transition-all duration-100 ${
        isDragging
          ? 'border-accent-blue/50 shadow-lg shadow-accent-blue/10'
          : 'border-hairline hover:border-hairline-strong'
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Drag handle */}
        <button
          className="text-ash hover:text-mute transition-colors mt-0.5 cursor-grab active:cursor-grabbing flex-shrink-0"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
        >
          <GripVertical size={16} />
        </button>

        {/* Rank */}
        <span className="text-xs font-mono text-stone w-5 text-right flex-shrink-0 mt-1">
          #{rank}
        </span>

        {/* Content */}
        <div className="flex-1 min-w-0">
          {/* Company + Title */}
          <div className="mb-2">
            <p className="text-sm font-semibold text-ink">{job.company}</p>
            <p className="text-sm text-body">{job.title}</p>
          </div>

          {/* Meta row */}
          <div className="flex items-center gap-3 text-xs text-mute mb-2 flex-wrap">
            {job.posted_date && <span>{job.posted_date}</span>}
            {job.location && <span>{job.location}</span>}
            <span className="bg-surface-card px-2 py-0.5 rounded text-ash">
              {job.source}
            </span>
            {job.salary && (
              <span className="text-accent-green">{job.salary}</span>
            )}
          </div>

          {/* Badges row */}
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <ScoreBadge score={job.score} />
            <VisaBadge status={job.visa_status} />
            {job.remote_friendly && <Badge variant="green">Remote</Badge>}
          </div>

          {/* Why */}
          {job.why && (
            <p className="text-xs text-mute italic leading-relaxed">
              {job.why}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2 flex-shrink-0">
          <a
            href={job.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-elevated text-xs text-ink hover:bg-surface-card transition-colors border border-hairline"
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink size={11} />
            View
          </a>
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (!tracked) track()
            }}
            disabled={tracking || tracked}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors border ${
              tracked
                ? 'border-accent-green/40 text-accent-green'
                : 'border-hairline text-ink hover:bg-surface-card bg-surface-elevated'
            }`}
          >
            {tracked ? <Check size={11} /> : <Plus size={11} />}
            {tracked ? 'Tracked' : tracking ? 'Tracking…' : 'Track'}
          </button>
        </div>
      </div>
    </div>
  )
}

const SOURCES = ['indeed', 'seek', 'deakin_talent', 'employer_pages', 'gradconnection']

export default function JobsPage() {
  const { data, loading, error } = useApiData(getLatestBrief)
  const [view, setView] = useState<View>('All')
  const topRoles = useMemo(() => data?.top_roles ?? [], [data])
  const allRoles = useMemo(() => data?.all_roles ?? [], [data])
  const allJobs = useMemo(
    () => (view === 'Top' ? topRoles : allRoles),
    [view, topRoles, allRoles]
  )
  const [jobs, setJobs] = useState<Job[]>([])
  const [filter, setFilter] = useState<Filter>('All')
  const [sort, setSort] = useState<SortKey>('Score')
  const [sourceFilter, setSourceFilter] = useState<string>('')

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  // Apply filters
  useEffect(() => {
    let filtered = [...allJobs]
    if (filter === 'High Score') filtered = filtered.filter((j) => j.score >= 50)
    if (filter === 'Visa Friendly')
      filtered = filtered.filter(
        (j) => j.visa_status === 'accepts_485' || j.visa_status === 'international_supported'
      )
    if (filter === 'Remote') filtered = filtered.filter((j) => j.remote_friendly)
    if (sourceFilter) filtered = filtered.filter((j) => j.source === sourceFilter)

    // Sort
    if (sort === 'Score') filtered.sort((a, b) => b.score - a.score)
    if (sort === 'Company') filtered.sort((a, b) => a.company.localeCompare(b.company))

    setJobs(filtered)
  }, [filter, sort, sourceFilter, allJobs])

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (over && active.id !== over.id) {
      setJobs((items) => {
        const ids = items.map((j, i) => `${i + 1}-${j.company}-${j.title}`)
        const oldIndex = ids.indexOf(active.id as string)
        const newIndex = ids.indexOf(over.id as string)
        return arrayMove(items, oldIndex, newIndex)
      })
    }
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
          icon={<Briefcase size={48} />}
          title="Could not load jobs"
          description={error}
        />
      </div>
    )
  }

  const filterPills = ['All', 'High Score', 'Visa Friendly', 'Remote']
  const activeSourcesInData = Array.from(new Set(allJobs.map((j) => j.source))).filter((s) =>
    SOURCES.includes(s)
  )

  return (
    <div className="p-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-semibold text-ink">
          {view === 'Top' ? 'Top Roles' : 'All Scraped Jobs'}
          <span className="ml-2 text-sm font-normal text-mute">
            ({jobs.length}
            {view === 'Top' && allRoles.length > jobs.length
              ? ` of ${allRoles.length} total`
              : view === 'All' && allRoles.length !== jobs.length
              ? ` of ${allRoles.length}`
              : ''}
            )
          </span>
        </h1>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ash">Sort:</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="bg-surface-elevated border border-hairline text-sm text-ink rounded-md px-2 py-1 text-xs focus:outline-none focus:border-hairline-strong"
          >
            <option value="Score">Score</option>
            <option value="Company">Company</option>
            <option value="Posted">Posted</option>
          </select>
        </div>
      </div>

      {/* View toggle: Top vs All */}
      <div className="mb-4">
        <PillTab
          tabs={['Top', 'All']}
          active={view}
          onChange={(v) => setView(v as View)}
        />
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {filterPills.map((f) => (
          <button
            key={f}
            onClick={() => { setFilter(f); if (f === 'All') setSourceFilter('') }}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              filter === f
                ? 'bg-surface-elevated text-ink'
                : 'text-mute hover:text-body'
            }`}
          >
            {f}
          </button>
        ))}
        {activeSourcesInData.length > 0 && (
          <>
            <span className="w-px h-4 bg-hairline mx-1" />
            {activeSourcesInData.map((s) => (
              <button
                key={s}
                onClick={() => setSourceFilter(sourceFilter === s ? '' : s)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  sourceFilter === s
                    ? 'bg-surface-elevated text-ink'
                    : 'text-mute hover:text-body'
                }`}
              >
                {s}
              </button>
            ))}
          </>
        )}
      </div>

      {/* Job List */}
      {jobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase size={48} />}
          title="No jobs match filters"
          description="Try clearing filters to see all jobs"
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={jobs.map((j, i) => `${i + 1}-${j.company}-${j.title}`)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {jobs.map((job, idx) => (
                <SortableJobCard
                  key={`${idx}-${job.company}-${job.title}`}
                  job={job}
                  rank={idx + 1}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  )
}
