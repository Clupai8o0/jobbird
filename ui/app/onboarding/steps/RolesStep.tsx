'use client'

import PillTab from '@/components/ui/PillTab'
import TagInput from '@/components/ui/TagInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import type { StudentAvailability } from '@/lib/types'
import type { OnboardingDraft } from '../types'
import {
  JOB_TITLE_SUGGESTIONS,
  INTERNSHIP_TITLE_SUGGESTIONS,
  EVENT_KEYWORD_SUGGESTIONS,
  HACKATHON_KEYWORD_SUGGESTIONS,
} from '../suggestions'

const AVAILABILITY_LABELS: Record<StudentAvailability, string> = {
  in_study: 'In study',
  on_break: 'On break',
  graduated: 'Graduated',
}

const AVAILABILITY_HELP: Record<StudentAvailability, string> = {
  in_study:
    'Student visa work-hour cap applies. Part-time + grad-pathway roles are prioritised.',
  on_break:
    'Summer / winter break — full-time work is allowed. Internships get a scoring boost.',
  graduated:
    '485 / post-study work visa. No cap. Hides the “requires visa sponsorship” penalty.',
}

const AVAILABILITY_OPTIONS: StudentAvailability[] = ['in_study', 'on_break', 'graduated']

export default function RolesStep({
  draft,
  onChange,
}: {
  draft: OnboardingDraft
  onChange: (patch: Partial<OnboardingDraft>) => void
}) {
  const setAvailability = (a: StudentAvailability) => onChange({ availability: a })
  const setTargets = (patch: Partial<OnboardingDraft['role_targets']>) =>
    onChange({ role_targets: { ...draft.role_targets, ...patch } })

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-base font-semibold text-ink mb-1">Availability</h3>
        <p className="text-xs text-mute mb-3 leading-relaxed">
          Drives which queries fire and how internships are scored.
        </p>
        <PillTab
          tabs={AVAILABILITY_OPTIONS.map((a) => AVAILABILITY_LABELS[a])}
          active={AVAILABILITY_LABELS[draft.availability]}
          onChange={(label) => {
            const match = AVAILABILITY_OPTIONS.find(
              (a) => AVAILABILITY_LABELS[a] === label,
            )
            if (match) setAvailability(match)
          }}
        />
        <p className="text-xs text-mute mt-3 leading-relaxed">
          {AVAILABILITY_HELP[draft.availability]}
        </p>
      </section>

      <div className="h-px bg-hairline" />

      <section>
        <h3 className="text-base font-semibold text-ink mb-1">Top roles shown</h3>
        <p className="text-xs text-mute mb-3 leading-relaxed">
          How many top-scoring jobs the pipeline keeps each run. <span className="text-ink">0</span> = all.
        </p>
        <input
          type="number"
          min={0}
          max={50}
          value={draft.top_roles_count}
          onChange={(e) => {
            const val = parseInt(e.target.value, 10)
            if (!isNaN(val)) onChange({ top_roles_count: val })
          }}
          className="w-24 rounded border border-hairline bg-surface px-3 py-1.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-accent-blue"
        />
      </section>

      <div className="h-px bg-hairline" />

      <TagInput
        label="Job Titles"
        tags={draft.role_targets.job_titles}
        onChange={(tags) => setTargets({ job_titles: tags })}
        suggestions={JOB_TITLE_SUGGESTIONS}
      />

      <div>
        <TagInput
          label="Internship Titles"
          tags={draft.role_targets.internship_titles}
          onChange={(tags) => setTargets({ internship_titles: tags })}
          suggestions={INTERNSHIP_TITLE_SUGGESTIONS}
        />
        <p className="text-xs text-mute mt-2 leading-relaxed">
          Fires only when availability is <span className="text-ink">On break</span> or{' '}
          <span className="text-ink">Graduated</span>.
        </p>
      </div>

      <div className="h-px bg-hairline" />

      <TagInput
        label="Event Keywords"
        tags={draft.role_targets.event_keywords}
        onChange={(tags) => setTargets({ event_keywords: tags })}
        suggestions={EVENT_KEYWORD_SUGGESTIONS}
      />
      <TagInput
        label="Hackathon Keywords"
        tags={draft.role_targets.hackathon_keywords}
        onChange={(tags) => setTargets({ hackathon_keywords: tags })}
        suggestions={HACKATHON_KEYWORD_SUGGESTIONS}
      />

      <div className="h-px bg-hairline" />

      <div className="space-y-4">
        <label className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink">Include remote / international hackathons</p>
            <p className="text-xs text-mute mt-1 leading-relaxed">
              Pulls online-format hackathons from Devpost, Luma, and Eventbrite&rsquo;s global feed.
            </p>
          </div>
          <ToggleSwitch
            checked={draft.role_targets.include_remote_hackathons}
            onChange={(val) => setTargets({ include_remote_hackathons: val })}
            label="Toggle remote hackathons"
          />
        </label>

        <label className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink">Allow unpaid internships</p>
            <p className="text-xs text-mute mt-1 leading-relaxed">
              When off, internships mentioning &ldquo;unpaid&rdquo;, &ldquo;volunteer&rdquo;,
              or &ldquo;stipend only&rdquo; are filtered out.
            </p>
          </div>
          <ToggleSwitch
            checked={draft.role_targets.allow_unpaid_internships}
            onChange={(val) => setTargets({ allow_unpaid_internships: val })}
            label="Toggle unpaid internships"
          />
        </label>
      </div>
    </div>
  )
}
