'use client'

import { Sparkles, SlidersHorizontal, Target, Filter, Cpu, type LucideIcon } from 'lucide-react'

export default function WelcomeStep() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-ink tracking-tight">
          Let&rsquo;s set up jobbird.
        </h2>
        <p className="text-sm text-mute mt-2 leading-relaxed max-w-lg">
          Five quick steps configure the daily brief: what you&rsquo;re looking for,
          how jobs get ranked, what to filter out, and which LLM to use.
          You can change any of this later from <span className="text-ink">Parameters</span>.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        <StepPreview icon={Target} title="Roles" body="Titles you want, availability, internships." />
        <StepPreview icon={SlidersHorizontal} title="Scoring" body="How recency, visa, remote weigh in." />
        <StepPreview icon={Filter} title="Filters" body="Blocked titles, locations, visa traps." />
        <StepPreview icon={Cpu} title="LLM" body="Provider, model, API keys." />
      </div>

      <div className="flex items-center gap-2 text-xs text-mute pt-2">
        <Sparkles size={14} className="text-accent-blue" />
        <span>Takes about two minutes.</span>
      </div>
    </div>
  )
}

function StepPreview({
  icon: Icon,
  title,
  body,
}: {
  icon: LucideIcon
  title: string
  body: string
}) {
  return (
    <div className="rounded-lg border border-hairline bg-surface p-3 flex gap-3">
      <span className="flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated text-ink shrink-0">
        <Icon size={16} className="text-mute" />
      </span>
      <div>
        <div className="text-sm font-medium text-ink">{title}</div>
        <div className="text-xs text-mute leading-snug">{body}</div>
      </div>
    </div>
  )
}
