'use client'

import { useEffect, useState, useCallback } from 'react'
import { getScoring, updateScoring } from '@/lib/api'
import type { ScoringWeights } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import Button from '@/components/ui/Button'

interface SliderDef {
  key: keyof ScoringWeights
  label: string
  min: number
  max: number
  color: string
}

const SLIDERS: SliderDef[] = [
  { key: 'target_employer', label: 'Target Employer Match', min: -100, max: 100, color: '#ffc533' },
  { key: 'recency_1day', label: 'Recent Post (≤1 day)', min: 0, max: 50, color: '#59d499' },
  { key: 'visa_support', label: 'Visa Support', min: 0, max: 50, color: '#57c1ff' },
  { key: 'grad_title', label: 'Graduate Title Match', min: 0, max: 30, color: '#57c1ff' },
  { key: 'remote_friendly', label: 'Remote Friendly', min: 0, max: 30, color: '#59d499' },
  { key: 'internship_boost_on_break', label: 'Internship Boost (on-break)', min: 0, max: 50, color: '#a78bfa' },
  { key: 'unclear_visa_penalty', label: 'Unclear Visa Penalty', min: -50, max: 0, color: '#ff6161' },
]

export default function ScoringTab() {
  const [weights, setWeights] = useState<ScoringWeights | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await getScoring()
      setWeights(data)
    } catch {
      setToast({ message: 'Failed to load scoring', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave() {
    if (!weights) return
    setSaving(true)
    try {
      const updated = await updateScoring(weights)
      setWeights(updated)
      setToast({ message: 'Scoring weights saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save scoring', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-12"><LoadingSpinner /></div>
  if (!weights) return <p className="text-accent-red text-sm">Failed to load scoring weights.</p>

  return (
    <div className="space-y-6 max-w-lg">
      <div className="p-3 bg-surface border border-hairline rounded-lg text-xs text-mute font-mono leading-relaxed">
        score = Σ(weight × match) — penalties applied if visa_status = unclear
      </div>

      <div className="space-y-5">
        {SLIDERS.map(({ key, label, min, max, color }) => {
          const val = weights[key]
          return (
            <div key={key}>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm text-body">{label}</label>
                <span
                  className="text-sm font-semibold font-mono"
                  style={{ color }}
                >
                  {val > 0 ? `+${val}` : val}
                </span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                value={val}
                onChange={(e) =>
                  setWeights({ ...weights, [key]: parseInt(e.target.value) })
                }
                className="w-full"
                style={{
                  accentColor: color,
                }}
              />
              <div className="flex justify-between text-xs text-ash mt-1">
                <span>{min}</span>
                <span>{max}</span>
              </div>
            </div>
          )
        })}
      </div>

      <Button variant="primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Weights'}
      </Button>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}
