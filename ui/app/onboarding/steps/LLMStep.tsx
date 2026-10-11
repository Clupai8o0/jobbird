'use client'

import { PROVIDERS, PROVIDER_LABELS, type ProviderName } from '@/lib/types'
import type { OnboardingDraft } from '../types'

const DEFAULT_MODELS: Record<ProviderName, string> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.0-flash',
  ollama: 'llama3.2',
}

export default function LLMStep({
  draft,
  onChange,
  defaultModels = DEFAULT_MODELS,
}: {
  draft: OnboardingDraft
  onChange: (patch: Partial<OnboardingDraft>) => void
  defaultModels?: Record<ProviderName, string>
}) {
  const setLLM = (patch: Partial<OnboardingDraft['llm']>) =>
    onChange({ llm: { ...draft.llm, ...patch } })

  const pickProvider = (provider: ProviderName) => {
    const model = defaultModels[provider] ?? draft.llm.default_model
    setLLM({ default_provider: provider, default_model: model })
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold text-ink mb-1">Default LLM provider</h3>
        <p className="text-xs text-mute leading-relaxed">
          Used for role one-liners, market insight, and tracker chat. You can
          override per-feature later in Parameters.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {PROVIDERS.map((p) => {
          const active = draft.llm.default_provider === p
          return (
            <button
              key={p}
              type="button"
              onClick={() => pickProvider(p)}
              className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                active
                  ? 'border-accent-blue bg-surface-elevated text-ink'
                  : 'border-hairline bg-surface text-body hover:border-hairline-strong'
              }`}
            >
              <div className="text-sm font-medium">{PROVIDER_LABELS[p]}</div>
              <div className="text-[10px] text-mute mt-1 truncate">
                {defaultModels[p]}
              </div>
            </button>
          )
        })}
      </div>

      <Field label="Default model">
        <input
          type="text"
          value={draft.llm.default_model}
          onChange={(e) => setLLM({ default_model: e.target.value })}
          className={inputCls}
          placeholder={defaultModels[draft.llm.default_provider]}
        />
      </Field>

      <div className="h-px bg-hairline" />

      <div>
        <h3 className="text-base font-semibold text-ink mb-1">API keys</h3>
        <p className="text-xs text-mute leading-relaxed">
          Only the provider you picked above is required. Leave blank to use{' '}
          <span className="text-ink">.env</span> values if already set.
        </p>
      </div>

      {draft.llm.default_provider === 'anthropic' && (
        <Field label="Anthropic API Key">
          <input
            type="password"
            value={draft.llm.anthropic_api_key ?? ''}
            onChange={(e) => setLLM({ anthropic_api_key: e.target.value || null })}
            className={inputCls}
            placeholder="sk-ant-..."
          />
        </Field>
      )}

      {draft.llm.default_provider === 'openai' && (
        <Field label="OpenAI API Key">
          <input
            type="password"
            value={draft.llm.openai_api_key ?? ''}
            onChange={(e) => setLLM({ openai_api_key: e.target.value || null })}
            className={inputCls}
            placeholder="sk-..."
          />
        </Field>
      )}

      {draft.llm.default_provider === 'gemini' && (
        <Field label="Gemini API Key">
          <input
            type="password"
            value={draft.llm.gemini_api_key ?? ''}
            onChange={(e) => setLLM({ gemini_api_key: e.target.value || null })}
            className={inputCls}
            placeholder="AIza..."
          />
        </Field>
      )}

      {draft.llm.default_provider === 'ollama' && (
        <Field label="Ollama Host">
          <input
            type="text"
            value={draft.llm.ollama_host}
            onChange={(e) => setLLM({ ollama_host: e.target.value })}
            className={inputCls}
            placeholder="http://localhost:11434"
          />
        </Field>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-mute mb-1.5 font-medium uppercase tracking-wide">
        {label}
      </label>
      {children}
    </div>
  )
}

const inputCls =
  'w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-sm text-ink placeholder:text-ash focus:outline-none focus:border-hairline-strong'
