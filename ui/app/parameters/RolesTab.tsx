'use client'

import { useCallback, useEffect, useState } from 'react'
import { getRoleTargets, updateRoleTargets } from '@/lib/api'
import type {
  RoleTargets,
  RoleTargetsResponse,
  StudentAvailability,
} from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import Button from '@/components/ui/Button'
import TagInput from '@/components/ui/TagInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import PillTab from '@/components/ui/PillTab'

const AVAILABILITY_LABELS: Record<StudentAvailability, string> = {
  in_study: 'In study',
  on_break: 'On break',
  graduated: 'Graduated',
}

const AVAILABILITY_HELP: Record<StudentAvailability, string> = {
  in_study:
    'Default. Student visa work-hour cap applies, so part-time + grad-pathway roles are prioritised.',
  on_break:
    'Summer / winter break — full-time work is allowed. Internship discovery is widened and full-time programs get a scoring boost.',
  graduated:
    '485 / post-study work visa. Everything is in-bounds; no cap. Hides the “requires visa sponsorship” penalty.',
}

export default function RolesTab() {
  const [data, setData] = useState<RoleTargetsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const resp = await getRoleTargets()
      setData(resp)
    } catch {
      setToast({ message: 'Failed to load role targets', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function setTargets(partial: Partial<RoleTargets>) {
    if (!data) return
    setData({ ...data, role_targets: { ...data.role_targets, ...partial } })
  }

  function setAvailability(value: StudentAvailability) {
    if (!data) return
    setData({ ...data, student_availability: value })
  }

  async function handleSave() {
    if (!data) return
    setSaving(true)
    try {
      const updated = await updateRoleTargets({
        role_targets: data.role_targets,
        student_availability: data.student_availability,
      })
      setData(updated)
      setToast({ message: 'Role targets saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save role targets', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-12"><LoadingSpinner /></div>
  if (!data) return <p className="text-accent-red text-sm">Failed to load role targets.</p>

  const targets = data.role_targets
  const availability = data.student_availability

  return (
    <div className="space-y-8 max-w-2xl">
      {/* Availability mode ─────────────────────────────────────────────── */}
      <section>
        <h2 className="text-sm font-semibold text-ink mb-2">Availability</h2>
        <p className="text-xs text-mute mb-3 leading-relaxed">
          Drives which queries fire, and how internships are scored. Switch to
          <span className="text-ink font-medium"> On break</span> over the holidays
          to widen the search to full-time summer / winter internships.
        </p>
        <PillTab
          tabs={data.availability_options.map((a) => AVAILABILITY_LABELS[a])}
          active={AVAILABILITY_LABELS[availability]}
          onChange={(label) => {
            const match = data.availability_options.find(
              (a) => AVAILABILITY_LABELS[a] === label,
            )
            if (match) setAvailability(match)
          }}
        />
        <p className="text-xs text-mute mt-3 leading-relaxed">
          {AVAILABILITY_HELP[availability]}
        </p>
      </section>

      <div className="h-px bg-hairline" />

      {/* Job titles ─────────────────────────────────────────────────────── */}
      <TagInput
        label="Job Titles (regular search)"
        tags={targets.job_titles}
        onChange={(tags) => setTargets({ job_titles: tags })}
      />

      {/* Internship titles ──────────────────────────────────────────────── */}
      <div>
        <TagInput
          label="Internship Titles"
          tags={targets.internship_titles}
          onChange={(tags) => setTargets({ internship_titles: tags })}
        />
        <p className="text-xs text-mute mt-2 leading-relaxed">
          Fires only when availability is <span className="text-ink">On break</span> or{' '}
          <span className="text-ink">Graduated</span>.
        </p>
      </div>

      <div className="h-px bg-hairline" />

      {/* Event + hackathon keywords ─────────────────────────────────────── */}
      <TagInput
        label="Event Keywords (Eventbrite, Meetup, Luma)"
        tags={targets.event_keywords}
        onChange={(tags) => setTargets({ event_keywords: tags })}
      />
      <TagInput
        label="Hackathon Keywords (Eventbrite, Luma, Devpost)"
        tags={targets.hackathon_keywords}
        onChange={(tags) => setTargets({ hackathon_keywords: tags })}
      />

      <div className="h-px bg-hairline" />

      {/* Flags ──────────────────────────────────────────────────────────── */}
      <div className="space-y-4">
        <label className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink">Include remote / international hackathons</p>
            <p className="text-xs text-mute mt-1 leading-relaxed">
              Pulls online-format hackathons from Devpost, Luma, and Eventbrite’s global feed
              in addition to Melbourne-only listings.
            </p>
          </div>
          <ToggleSwitch
            checked={targets.include_remote_hackathons}
            onChange={(val) => setTargets({ include_remote_hackathons: val })}
            label="Toggle remote hackathons"
          />
        </label>

        <label className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink">Allow unpaid internships</p>
            <p className="text-xs text-mute mt-1 leading-relaxed">
              When off, internships whose description mentions “unpaid”, “volunteer”, or
              “stipend only” are filtered out.
            </p>
          </div>
          <ToggleSwitch
            checked={targets.allow_unpaid_internships}
            onChange={(val) => setTargets({ allow_unpaid_internships: val })}
            label="Toggle unpaid internships"
          />
        </label>
      </div>

      <Button variant="primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Role Targets'}
      </Button>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}
