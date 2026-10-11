'use client'

import type { ScoringWeights } from '@/lib/types'
import type { OnboardingDraft } from '../types'

interface SliderDef {
  key: keyof ScoringWeights
  label: string
  help: string
  min: number
  max: number
  color: string
}

const SLIDERS: SliderDef[] = [
  {
    key: 'target_employer',
    label: 'Target Employer Match',
    help: 'Boost for companies on your target list. Negative to penalise.',
    min: -100,
    max: 100,
    color: '#ffc533',
  },
  {
    key: 'recency_1day',
    label: 'Recent Post (≤1 day)',
    help: 'Boost for jobs posted within 24 hours.',
    min: 0,
    max: 50,
    color: '#59d499',
  },
  {
    key: 'visa_support',
    label: 'Visa Support',
    help: 'Boost when the listing explicitly supports your visa.',
    min: 0,
    max: 50,
    color: '#57c1ff',
  },
  {
    key: 'grad_title',
    label: 'Graduate Title Match',
    help: 'Boost for graduate-program titles.',
    min: 0,
    max: 30,
    color: '#57c1ff',
  },
  {
    key: 'remote_friendly',
    label: 'Remote Friendly',
    help: 'Boost for remote / hybrid roles.',
    min: 0,
    max: 30,
    color: '#59d499',
  },
  {
    key: 'internship_boost_on_break',
    label: 'Internship Boost (on-break)',
    help: 'Only applied when availability is On break.',
    min: 0,
    max: 50,
    color: '#a78bfa',
  },
  {
    key: 'unclear_visa_penalty',
    label: 'Unclear Visa Penalty',
    help: 'Negative weight for listings whose visa stance is ambiguous.',
    min: -50,
    max: 0,
    color: '#ff6161',
  },
]

export default function ScoringStep({
  draft,
  onChange,
}: {
  draft: OnboardingDraft
  onChange: (patch: Partial<OnboardingDraft>) => void
}) {
  const setWeight = (key: keyof ScoringWeights, value: number) =>
    onChange({ scoring: { ...draft.scoring, [key]: value } })

  return (
    <div className="space-y-6">
      <div className="p-3 bg-surface border border-hairline rounded-lg text-xs text-mute font-mono leading-relaxed">
        score = Σ(weight × match) — penalties applied if visa_status = unclear
      </div>

      <div className="space-y-5">
        {SLIDERS.map(({ key, label, help, min, max, color }) => {
          const val = draft.scoring[key]
          return (
            <div key={key}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-sm text-body">{label}</label>
                <span
                  className="text-sm font-semibold font-mono"
                  style={{ color }}
                >
                  {val > 0 ? `+${val}` : val}
                </span>
              </div>
              <p className="text-xs text-mute mb-2 leading-relaxed">{help}</p>
              <input
                type="range"
                min={min}
                max={max}
                value={val}
                onChange={(e) => setWeight(key, parseInt(e.target.value, 10))}
                className="w-full"
                style={{ accentColor: color }}
              />
              <div className="flex justify-between text-xs text-ash mt-1">
                <span>{min}</span>
                <span>{max}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
