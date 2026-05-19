'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Globe,
  GraduationCap,
  Building,
  Users,
  CalendarDays,
  Code2,
  Linkedin,
  Sparkles,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  getSourceOptions,
  getSources,
  updateSourceOptions,
  updateSources,
} from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import type { DeakinTalentOptions, SourceOptions, Sources } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import Toast from '@/components/ui/Toast'

interface SourceDef {
  key: keyof Sources
  name: string
  description: string
  type: 'Jobs' | 'Events' | 'Hackathons'
  icon: LucideIcon
  note?: string
}

const SOURCE_DEFS: SourceDef[] = [
  {
    key: 'indeed',
    name: 'Indeed',
    description: 'Scrapes graduate and junior software engineering jobs from Indeed Australia.',
    type: 'Jobs',
    icon: Globe,
  },
  {
    key: 'seek',
    name: 'Seek',
    description: "Scrapes jobs from Seek.com.au — Australia's largest job board.",
    type: 'Jobs',
    icon: Globe,
  },
  {
    key: 'deakin_talent',
    name: 'Deakin Talent',
    description:
      'Scrapes the DeakinTalent portal across multiple categories (Jobs, Internships, and the planned Student Jobs section).',
    type: 'Jobs',
    icon: GraduationCap,
    note: 'Requires Keychain cookie setup',
  },
  {
    key: 'employer_pages',
    name: 'Employer Pages',
    description: 'Directly crawls career pages of target employers for open positions.',
    type: 'Jobs',
    icon: Building,
  },
  {
    key: 'gradconnection',
    name: 'GradConnection',
    description: 'Scrapes graduate job listings from GradConnection Australia.',
    type: 'Jobs',
    icon: GraduationCap,
  },
  {
    key: 'meetup',
    name: 'Meetup',
    description: 'Discovers tech meetups and networking events from Meetup.com.',
    type: 'Events',
    icon: Users,
  },
  {
    key: 'eventbrite',
    name: 'Eventbrite',
    description: 'Finds hackathons and tech events from Eventbrite — Melbourne + global online when remote hackathons are enabled.',
    type: 'Hackathons',
    icon: CalendarDays,
  },
  {
    key: 'luma',
    name: 'Luma',
    description: 'Discovers tech events and hackathons from lu.ma — Melbourne city feed, global online feed, and hackathon keyword searches.',
    type: 'Events',
    icon: Sparkles,
  },
  {
    key: 'devpost',
    name: 'Devpost',
    description: 'Primary source for global online hackathons — uses Devpost’s JSON API to surface open submissions worldwide.',
    type: 'Hackathons',
    icon: Code2,
  },
  {
    key: 'linkedin',
    name: 'LinkedIn',
    description: 'LinkedIn Jobs search for Melbourne SWE roles. Off by default — requires you to paste an `li_at` cookie via the refresh_linkedin_cookie.py script.',
    type: 'Jobs',
    icon: Linkedin,
    note: 'Requires Keychain cookie. LinkedIn ToS prohibits scraping — expect breakage / account risk.',
  },
]

const typeColors: Record<string, string> = {
  Jobs: 'bg-accent-blue-soft text-accent-blue',
  Events: 'bg-accent-green-soft text-accent-green',
  Hackathons: 'bg-accent-yellow-soft text-accent-yellow',
}

interface DeakinTalentCategoryRow {
  key: 'jobs' | 'internships' | 'student_jobs'
  label: string
  hint: string
  toggleField: keyof DeakinTalentOptions
  queryField: keyof DeakinTalentOptions
}

const DEAKIN_CATEGORIES: DeakinTalentCategoryRow[] = [
  {
    key: 'jobs',
    label: 'Jobs',
    hint: 'Default feed — leave the query empty unless DeakinTalent changes the URL.',
    toggleField: 'scrape_jobs',
    queryField: 'jobs_query',
  },
  {
    key: 'internships',
    label: 'Internships',
    hint: 'Same page, internship filter. Tune the query string if DeakinTalent renames the param.',
    toggleField: 'scrape_internships',
    queryField: 'internships_query',
  },
  {
    key: 'student_jobs',
    label: 'Student Jobs (planned)',
    hint: 'Scaffolded for a future DeakinTalent launch — enable once the section goes live.',
    toggleField: 'scrape_student_jobs',
    queryField: 'student_jobs_query',
  },
]

function DeakinTalentSubPanel({
  options,
  sourceEnabled,
  onChange,
}: {
  options: DeakinTalentOptions
  sourceEnabled: boolean
  onChange: (patch: Partial<DeakinTalentOptions>) => void
}) {
  return (
    <div
      className={`mt-4 pt-4 border-t border-hairline space-y-3 ${
        sourceEnabled ? '' : 'opacity-60'
      }`}
    >
      <p className="text-xs uppercase tracking-wide font-medium text-mute">
        Categories
      </p>
      {DEAKIN_CATEGORIES.map((cat) => {
        const enabled = Boolean(options[cat.toggleField])
        const query = String(options[cat.queryField] ?? '')
        return (
          <div key={cat.key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-ink">{cat.label}</p>
                <p className="text-[11px] text-mute leading-snug">{cat.hint}</p>
              </div>
              <ToggleSwitch
                checked={enabled}
                onChange={(val) => onChange({ [cat.toggleField]: val } as Partial<DeakinTalentOptions>)}
                disabled={!sourceEnabled}
                label={`Toggle ${cat.label}`}
              />
            </div>
            <input
              type="text"
              value={query}
              disabled={!sourceEnabled || !enabled}
              onChange={(e) =>
                onChange({ [cat.queryField]: e.target.value } as Partial<DeakinTalentOptions>)
              }
              placeholder="?type=…"
              spellCheck={false}
              className="w-full bg-surface-elevated border border-hairline rounded-md px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ash focus:outline-none focus:border-hairline-strong disabled:opacity-50"
            />
          </div>
        )
      })}
    </div>
  )
}

export default function SourcesPage() {
  const { data, loading, error, reload } = useApiData(getSources)
  const [optimistic, setOptimistic] = useState<Sources | null>(null)
  const [options, setOptions] = useState<SourceOptions | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(true)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const loadOptions = useCallback(async () => {
    try {
      const opts = await getSourceOptions()
      setOptions(opts)
    } catch {
      setToast({ message: 'Failed to load source options', type: 'error' })
    } finally {
      setOptionsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadOptions()
  }, [loadOptions])

  const sources = optimistic ?? data

  async function handleToggle(key: keyof Sources, val: boolean) {
    if (!sources) return
    setOptimistic({ ...sources, [key]: val })
    try {
      await updateSources({ [key]: val })
      setToast({ message: `${key} ${val ? 'enabled' : 'disabled'}`, type: 'success' })
      setOptimistic(null)
      await reload()
    } catch {
      setOptimistic(null)
      setToast({ message: 'Failed to update source', type: 'error' })
    }
  }

  async function handleDeakinOptions(patch: Partial<DeakinTalentOptions>) {
    if (!options) return
    const prev = options
    const next: SourceOptions = {
      ...prev,
      deakin_talent: { ...prev.deakin_talent, ...patch },
    }
    setOptions(next)
    try {
      const fresh = await updateSourceOptions({ deakin_talent: patch })
      setOptions(fresh)
    } catch {
      setOptions(prev)
      setToast({ message: 'Failed to save DeakinTalent options', type: 'error' })
    }
  }

  if (loading || optionsLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size={32} />
      </div>
    )
  }

  if (error || !sources) {
    return (
      <div className="p-8 text-accent-red text-sm">
        {error || 'Failed to load sources'}
      </div>
    )
  }

  return (
    <div className="p-6 max-w-4xl">
      <h1 className="text-xl font-semibold text-ink mb-6">Sources</h1>

      <div className="grid grid-cols-2 gap-4">
        {SOURCE_DEFS.map((src) => {
          const Icon = src.icon
          const enabled = sources[src.key]

          return (
            <div
              key={src.key}
              className={`bg-surface border rounded-lg p-5 transition-colors ${
                enabled ? 'border-hairline' : 'border-hairline opacity-60'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-md bg-surface-card flex items-center justify-center flex-shrink-0">
                  <Icon size={16} className="text-mute" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{src.name}</p>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${typeColors[src.type]}`}
                      >
                        {src.type}
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={enabled}
                      onChange={(val) => handleToggle(src.key, val)}
                      label={`Toggle ${src.name}`}
                    />
                  </div>
                  <p className="text-xs text-mute leading-relaxed">{src.description}</p>
                  {src.note && (
                    <p className="text-xs text-accent-yellow mt-2">
                      ⚠ {src.note}
                    </p>
                  )}
                  {src.key === 'deakin_talent' && options && (
                    <DeakinTalentSubPanel
                      options={options.deakin_talent}
                      sourceEnabled={enabled}
                      onChange={handleDeakinOptions}
                    />
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  )
}
