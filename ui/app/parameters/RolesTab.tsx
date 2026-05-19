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

const JOB_TITLE_SUGGESTIONS = [
  // Graduate / entry-level
  'graduate software engineer',
  'graduate software developer',
  'graduate developer',
  'graduate frontend developer',
  'graduate backend developer',
  'graduate full stack developer',
  'graduate data engineer',
  'graduate data scientist',
  'graduate machine learning engineer',
  'graduate devops engineer',
  'graduate cloud engineer',
  'graduate mobile developer',
  'graduate ios developer',
  'graduate android developer',
  'graduate qa engineer',
  'graduate site reliability engineer',
  'graduate platform engineer',
  'graduate security engineer',
  'graduate embedded engineer',
  // Junior
  'junior software engineer',
  'junior software developer',
  'junior developer',
  'junior frontend developer',
  'junior backend developer',
  'junior full stack developer',
  'junior data engineer',
  'junior data scientist',
  'junior machine learning engineer',
  'junior devops engineer',
  'junior cloud engineer',
  'junior mobile developer',
  'junior ios developer',
  'junior android developer',
  'junior qa engineer',
  'junior sre',
  'junior platform engineer',
  'junior security analyst',
  // Entry-level / Associate
  'entry level software engineer',
  'entry level developer',
  'associate software engineer',
  'associate developer',
  'associate software developer',
  'associate frontend engineer',
  'associate backend engineer',
  'associate data engineer',
  'associate machine learning engineer',
  // Internship-style full-time
  'software engineer intern',
  'software developer intern',
  // Grad programs
  'technology graduate program',
  'engineering graduate program',
  'software graduate program',
  'technology graduate',
  // Role-specific
  'software engineer',
  'software developer',
  'full stack developer',
  'frontend developer',
  'frontend engineer',
  'backend developer',
  'backend engineer',
  'web developer',
  'react developer',
  'python developer',
  'data engineer',
  'data analyst',
  'data scientist',
  'machine learning engineer',
  'ai engineer',
  'mlops engineer',
  'devops engineer',
  'cloud engineer',
  'platform engineer',
  'site reliability engineer',
  'infrastructure engineer',
  'mobile developer',
  'ios developer',
  'android developer',
  'react native developer',
  'flutter developer',
  'qa engineer',
  'test engineer',
  'automation engineer',
  'embedded software engineer',
  'systems programmer',
  'security engineer',
  'cybersecurity analyst',
  'network engineer',
  'blockchain developer',
  'game developer',
  'technical support engineer',
]

const INTERNSHIP_TITLE_SUGGESTIONS = [
  // Generic internship patterns
  'software engineering intern',
  'software developer intern',
  'software engineering internship',
  'engineering internship',
  'technology internship',
  'tech intern',
  'it intern',
  // Seasonal
  'summer internship software',
  'summer internship technology',
  'summer intern software engineer',
  'summer intern developer',
  'winter internship software',
  'winter intern software engineer',
  'vacation program software',
  'vacation program technology',
  'holiday internship software',
  // Specific discipline
  'frontend internship',
  'backend internship',
  'full stack internship',
  'web development internship',
  'data science internship',
  'data engineering internship',
  'machine learning internship',
  'ai internship',
  'devops internship',
  'cloud internship',
  'mobile development internship',
  'ios internship',
  'android internship',
  'qa internship',
  'cybersecurity internship',
  // Corporate / graduate program formats
  'technology graduate program',
  'graduate technology program',
  'digital internship',
  'cadet program software',
  'cadetship software',
  'vacation scholarship',
  'internship software developer',
  'unpaid internship software',
  'student placement software',
  'work integrated learning software',
  'wil placement technology',
  'cooperative education software',
  'co-op software engineer',
  'industry placement developer',
]

const EVENT_KEYWORD_SUGGESTIONS = [
  // Tech domains
  'software-engineering',
  'web-development',
  'frontend',
  'backend',
  'fullstack',
  'mobile-development',
  'data-science',
  'machine-learning',
  'artificial-intelligence',
  'deep-learning',
  'nlp',
  'computer-vision',
  'cloud-computing',
  'devops',
  'kubernetes',
  'docker',
  'platform-engineering',
  'site-reliability',
  'cybersecurity',
  'blockchain',
  'web3',
  'game-development',
  'embedded-systems',
  'open-source',
  // Languages & frameworks
  'python',
  'javascript',
  'typescript',
  'rust',
  'go',
  'java',
  'kotlin',
  'swift',
  'react',
  'vue',
  'angular',
  'nextjs',
  'nodejs',
  'django',
  'fastapi',
  // Community & networking
  'tech-meetup',
  'developer-meetup',
  'startup-meetup',
  'networking-tech',
  'student-tech',
  'women-in-tech',
  'diversity-in-tech',
  'tech-community',
  // AI & data
  'AI machine learning',
  'generative-ai',
  'llm',
  'data-engineering',
  'analytics',
  'big-data',
  // Career
  'career-fair',
  'graduate-careers',
  'tech-careers',
  'internship-fair',
]

const HACKATHON_KEYWORD_SUGGESTIONS = [
  'hackathon',
  'student hackathon',
  'university hackathon',
  'ai hackathon',
  'ml hackathon',
  'data hackathon',
  'web3 hackathon',
  'blockchain hackathon',
  'open source hackathon',
  'social good hackathon',
  'climate hackathon',
  'health hackathon',
  'fintech hackathon',
  'edtech hackathon',
  'game jam',
  'code jam',
  'coding challenge',
  'programming contest',
  'capture the flag',
  'ctf',
  'build-a-thon',
  'ideathon',
  'startup weekend',
  'design sprint',
  'sprint',
  'innovation challenge',
  'coding competition',
  'developer challenge',
  'tech challenge',
  '24 hour hackathon',
  '48 hour hackathon',
  'weekend hackathon',
]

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
        top_roles_count: data.top_roles_count,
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

      {/* Top roles count ────────────────────────────────────────────────── */}
      <section>
        <h2 className="text-sm font-semibold text-ink mb-2">Top roles shown</h2>
        <p className="text-xs text-mute mb-3 leading-relaxed">
          How many top-scoring jobs the pipeline keeps after each run. Set to <span className="text-ink">0</span> to show all.
        </p>
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={0}
            max={50}
            value={data.top_roles_count}
            onChange={(e) => {
              const val = parseInt(e.target.value, 10)
              if (!isNaN(val)) setData({ ...data, top_roles_count: val })
            }}
            className="w-24 rounded border border-hairline bg-surface px-3 py-1.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-accent-blue"
          />
          {data.top_roles_count === 0 && (
            <span className="text-xs text-mute">all roles</span>
          )}
        </div>
      </section>

      <div className="h-px bg-hairline" />

      {/* Job titles ─────────────────────────────────────────────────────── */}
      <TagInput
        label="Job Titles (regular search)"
        tags={targets.job_titles}
        onChange={(tags) => setTargets({ job_titles: tags })}
        suggestions={JOB_TITLE_SUGGESTIONS}
      />

      {/* Internship titles ──────────────────────────────────────────────── */}
      <div>
        <TagInput
          label="Internship Titles"
          tags={targets.internship_titles}
          onChange={(tags) => setTargets({ internship_titles: tags })}
          suggestions={INTERNSHIP_TITLE_SUGGESTIONS}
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
        suggestions={EVENT_KEYWORD_SUGGESTIONS}
      />
      <TagInput
        label="Hackathon Keywords (Eventbrite, Luma, Devpost)"
        tags={targets.hackathon_keywords}
        onChange={(tags) => setTargets({ hackathon_keywords: tags })}
        suggestions={HACKATHON_KEYWORD_SUGGESTIONS}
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
