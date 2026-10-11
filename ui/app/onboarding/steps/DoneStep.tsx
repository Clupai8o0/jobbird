'use client'

import Link from 'next/link'
import { CheckCircle2 } from 'lucide-react'
import type { OnboardingDraft } from '../types'

export default function DoneStep({ draft }: { draft: OnboardingDraft }) {
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="flex items-center justify-center w-10 h-10 rounded-full bg-accent-green/10 text-accent-green shrink-0">
          <CheckCircle2 size={22} />
        </span>
        <div>
          <h2 className="text-2xl font-semibold text-ink tracking-tight">
            You&rsquo;re set.
          </h2>
          <p className="text-sm text-mute mt-1 leading-relaxed max-w-lg">
            Configuration saved. Kick off your first daily brief from the{' '}
            <Link href="/run" className="text-accent-blue underline-offset-2 hover:underline">
              Run
            </Link>{' '}
            page, or jump straight to the{' '}
            <Link href="/" className="text-accent-blue underline-offset-2 hover:underline">
              Dashboard
            </Link>
            .
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-hairline bg-surface p-4 space-y-2 max-w-lg">
        <SummaryRow label="Availability" value={draft.availability.replace('_', ' ')} />
        <SummaryRow label="Job titles" value={`${draft.role_targets.job_titles.length} entries`} />
        <SummaryRow label="Top roles shown" value={String(draft.top_roles_count)} />
        <SummaryRow label="Provider" value={draft.llm.default_provider} />
        <SummaryRow label="Model" value={draft.llm.default_model} />
        <SummaryRow
          label="Filters"
          value={`${draft.filters.blocked_titles.length + draft.filters.blocked_locations.length + draft.filters.visa_block_patterns.length} patterns`}
        />
      </div>

      <p className="text-xs text-mute">
        Tweak anything from <Link href="/parameters" className="text-ink underline-offset-2 hover:underline">Parameters</Link>{' '}
        — or re-run this wizard via <code className="text-ink">scripts/refresh-onboarding</code>.
      </p>
    </div>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-mute">{label}</span>
      <span className="text-ink font-medium">{value}</span>
    </div>
  )
}
