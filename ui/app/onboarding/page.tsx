'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Check } from 'lucide-react'
import { getConfig, getRoleTargets, updateConfig, updateRoleTargets, type LLMPatch } from '@/lib/api'
import Button from '@/components/ui/Button'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import { ONBOARDING_COMPLETE_KEY, draftFromConfig, type OnboardingDraft } from './types'
import WelcomeStep from './steps/WelcomeStep'
import RolesStep from './steps/RolesStep'
import ScoringStep from './steps/ScoringStep'
import FiltersStep from './steps/FiltersStep'
import LLMStep from './steps/LLMStep'
import DoneStep from './steps/DoneStep'

const STEPS = ['Welcome', 'Roles', 'Scoring', 'Filters', 'LLM', 'Done'] as const

export default function OnboardingPage() {
  const router = useRouter()
  const [draft, setDraft] = useState<OnboardingDraft | null>(null)
  const [loading, setLoading] = useState(true)
  const [stepIdx, setStepIdx] = useState(0)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const [config, roleResp] = await Promise.all([getConfig(), getRoleTargets()])
      setDraft(draftFromConfig(config, roleResp.top_roles_count))
    } catch {
      setToast({ message: 'Failed to load current config', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const patchDraft = (patch: Partial<OnboardingDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  async function saveAll() {
    if (!draft) return
    setSaving(true)
    try {
      const llmPatch: LLMPatch = {
        default_provider: draft.llm.default_provider,
        default_model: draft.llm.default_model,
        ollama_host: draft.llm.ollama_host,
      }
      if (draft.llm.anthropic_api_key !== null) llmPatch.anthropic_api_key = draft.llm.anthropic_api_key
      if (draft.llm.openai_api_key !== null) llmPatch.openai_api_key = draft.llm.openai_api_key
      if (draft.llm.gemini_api_key !== null) llmPatch.gemini_api_key = draft.llm.gemini_api_key

      await updateConfig({
        vault_path: draft.paths.vault_path,
        profile_path: draft.paths.profile_path,
        log_level: draft.paths.log_level,
        scoring_weights: draft.scoring,
        filter_rules: draft.filters,
        role_targets: draft.role_targets,
        student_availability: draft.availability,
        llm: llmPatch,
      })
      await updateRoleTargets({
        role_targets: draft.role_targets,
        student_availability: draft.availability,
        top_roles_count: draft.top_roles_count,
      })
      try {
        localStorage.setItem(ONBOARDING_COMPLETE_KEY, new Date().toISOString())
      } catch {
        // localStorage unavailable — first-visit redirect just won't be suppressed.
      }
      setToast({ message: 'Onboarding saved', type: 'success' })
      setStepIdx(STEPS.length - 1)
    } catch {
      setToast({ message: 'Failed to save onboarding', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <LoadingSpinner />
      </div>
    )
  }
  if (!draft) {
    return <p className="p-6 text-accent-red text-sm">Failed to load configuration.</p>
  }

  const currentStep = STEPS[stepIdx]
  const isFirst = stepIdx === 0
  const isLastConfig = stepIdx === STEPS.length - 2 // LLM step
  const isDone = stepIdx === STEPS.length - 1

  return (
    <div className="min-h-screen flex flex-col">
      <div className="border-b border-hairline">
        <div className="max-w-3xl mx-auto px-6 py-6">
          <ProgressBar stepIdx={stepIdx} />
          <p className="text-xs text-mute mt-3">
            Step {stepIdx + 1} of {STEPS.length} · {currentStep}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-6 py-8 pb-32">
          {currentStep === 'Welcome' && <WelcomeStep />}
          {currentStep === 'Roles' && <RolesStep draft={draft} onChange={patchDraft} />}
          {currentStep === 'Scoring' && <ScoringStep draft={draft} onChange={patchDraft} />}
          {currentStep === 'Filters' && <FiltersStep draft={draft} onChange={patchDraft} />}
          {currentStep === 'LLM' && <LLMStep draft={draft} onChange={patchDraft} />}
          {currentStep === 'Done' && <DoneStep draft={draft} />}
        </div>
      </div>

      <div className="border-t border-hairline bg-surface">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between gap-3">
          <Button
            variant="tertiary"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={isFirst || isDone}
          >
            <ChevronLeft size={14} className="inline-block -ml-1 mr-1" />
            Back
          </Button>

          <div className="text-xs text-mute hidden sm:block">
            {STEPS.map((label, i) => (
              <span key={label} className="mx-1">
                <span
                  className={
                    i === stepIdx
                      ? 'text-ink font-medium'
                      : i < stepIdx
                      ? 'text-body'
                      : 'text-ash'
                  }
                >
                  {label}
                </span>
                {i < STEPS.length - 1 && <span className="text-ash"> › </span>}
              </span>
            ))}
          </div>

          {isDone ? (
            <Button variant="primary" onClick={() => router.push('/')}>
              Go to Dashboard
            </Button>
          ) : isLastConfig ? (
            <Button variant="primary" onClick={saveAll} disabled={saving}>
              {saving ? 'Saving…' : (
                <>
                  <Check size={14} className="inline-block -ml-1 mr-1" />
                  Save & Finish
                </>
              )}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
            >
              Next
              <ChevronRight size={14} className="inline-block -mr-1 ml-1" />
            </Button>
          )}
        </div>
      </div>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}

function ProgressBar({ stepIdx }: { stepIdx: number }) {
  return (
    <div className="flex items-center gap-2">
      {STEPS.map((label, i) => {
        const reached = i <= stepIdx
        const current = i === stepIdx
        return (
          <div key={label} className="flex items-center gap-2 flex-1">
            <span
              className={`w-3 h-3 rounded-full border transition-colors ${
                reached
                  ? 'bg-accent-blue border-accent-blue'
                  : 'bg-surface border-hairline'
              } ${current ? 'ring-2 ring-accent-blue/30' : ''}`}
              aria-label={label}
            />
            {i < STEPS.length - 1 && (
              <span
                className={`flex-1 h-px ${
                  i < stepIdx ? 'bg-accent-blue' : 'bg-hairline'
                }`}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
