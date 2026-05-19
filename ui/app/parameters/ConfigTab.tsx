'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { getConfig, updateConfig, type LLMPatch } from '@/lib/api'
import {
  LLM_FEATURES,
  LLM_FEATURE_LABELS,
  PROVIDERS,
  PROVIDER_LABELS,
  type Config,
  type FeatureOverride,
  type LLMFeature,
  type ProviderName,
} from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import Button from '@/components/ui/Button'

// Local edit-state for the LLM section. Distinct from Config so the form can
// hold transient values (e.g. unsaved API keys) without polluting the loaded
// config. ``null`` for credentials means "untouched"; "" means "explicit clear".
interface LLMFormState {
  default_provider: ProviderName
  default_model: string
  ollama_host: string
  anthropic_api_key: string | null
  openai_api_key: string | null
  gemini_api_key: string | null
  feature_overrides: Partial<Record<LLMFeature, FeatureOverride>>
}

function initialLLMState(config: Config): LLMFormState {
  return {
    default_provider: config.llm.default_provider,
    default_model: config.llm.default_model,
    ollama_host: config.llm.ollama_host,
    anthropic_api_key: null,
    openai_api_key: null,
    gemini_api_key: null,
    feature_overrides: { ...config.llm.feature_overrides },
  }
}

export default function ConfigTab() {
  const [config, setConfig] = useState<Config | null>(null)
  const [llmForm, setLLMForm] = useState<LLMFormState | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await getConfig()
      setConfig(data)
      setLLMForm(initialLLMState(data))
    } catch {
      setToast({ message: 'Failed to load config', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave() {
    if (!config || !llmForm) return
    setSaving(true)
    try {
      const llmPatch: LLMPatch = {
        default_provider: llmForm.default_provider,
        default_model: llmForm.default_model,
        ollama_host: llmForm.ollama_host,
        feature_overrides: Object.fromEntries(
          Object.entries(llmForm.feature_overrides).filter(
            ([, v]) => v && (v.provider || v.model)
          )
        ),
      }
      // Only include credentials the user actually touched (non-null).
      if (llmForm.anthropic_api_key !== null) llmPatch.anthropic_api_key = llmForm.anthropic_api_key
      if (llmForm.openai_api_key !== null) llmPatch.openai_api_key = llmForm.openai_api_key
      if (llmForm.gemini_api_key !== null) llmPatch.gemini_api_key = llmForm.gemini_api_key

      const updated = await updateConfig({
        vault_path: config.vault_path,
        profile_path: config.profile_path,
        log_level: config.log_level,
        llm: llmPatch,
      })
      setConfig(updated)
      setLLMForm(initialLLMState(updated))
      setToast({ message: 'Configuration saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save config', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-12"><LoadingSpinner /></div>
  if (!config || !llmForm) return <p className="text-accent-red text-sm">Failed to load configuration.</p>

  return (
    <div className="space-y-8 max-w-2xl">
      <PathsSection config={config} setConfig={setConfig} />
      <LLMSection
        config={config}
        form={llmForm}
        setForm={setLLMForm}
      />

      <Button variant="primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Configuration'}
      </Button>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}

// ─── Paths + log level (the non-LLM env settings) ───────────────────────────

function PathsSection({
  config,
  setConfig,
}: {
  config: Config
  setConfig: (c: Config) => void
}) {
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold text-ink uppercase tracking-wide">Paths</h2>
      <Field label="Vault Path">
        <input
          type="text"
          value={config.vault_path}
          onChange={(e) => setConfig({ ...config, vault_path: e.target.value })}
          className={inputCls}
          placeholder="/path/to/vault"
        />
      </Field>
      <Field label="Profile Path">
        <input
          type="text"
          value={config.profile_path ?? ''}
          onChange={(e) => setConfig({ ...config, profile_path: e.target.value || null })}
          className={inputCls}
          placeholder="Optional: /path/to/vault/00-meta/profile.md"
        />
      </Field>
      <Field label="Log Level">
        <select
          value={config.log_level}
          onChange={(e) => setConfig({ ...config, log_level: e.target.value })}
          className={inputCls}
        >
          {['DEBUG', 'INFO', 'WARNING', 'ERROR'].map((lvl) => (
            <option key={lvl} value={lvl}>{lvl}</option>
          ))}
        </select>
      </Field>
    </section>
  )
}

// ─── LLM provider section ───────────────────────────────────────────────────

function LLMSection({
  config,
  form,
  setForm,
}: {
  config: Config
  form: LLMFormState
  setForm: (f: LLMFormState) => void
}) {
  const defaultModels = config.llm.default_models

  const updateProvider = (provider: ProviderName) => {
    // Snap the model to that provider's default if the current model name
    // clearly belongs to a different provider — avoids sending a Claude id
    // to OpenAI's API on save.
    const newModel = defaultModels[provider] ?? form.default_model
    setForm({ ...form, default_provider: provider, default_model: newModel })
  }

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-ink uppercase tracking-wide">LLM Provider</h2>
        <p className="text-xs text-mute mt-1">
          Pick the default provider used for every Claude-shaped feature. Per-feature
          overrides below let you mix providers — useful for keeping Claude on
          insights (web search) while running chat on a cheaper model.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field label="Default Provider">
          <select
            value={form.default_provider}
            onChange={(e) => updateProvider(e.target.value as ProviderName)}
            className={inputCls}
          >
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
            ))}
          </select>
        </Field>
        <Field label="Default Model">
          <input
            type="text"
            value={form.default_model}
            onChange={(e) => setForm({ ...form, default_model: e.target.value })}
            className={inputCls}
            placeholder={defaultModels[form.default_provider]}
          />
        </Field>
      </div>

      {/* Credentials */}
      <div className="space-y-3">
        <h3 className="text-xs font-medium text-mute uppercase tracking-wide">Credentials</h3>

        <CredentialField
          label="Anthropic API Key"
          status={config.llm.credentials.anthropic}
          value={form.anthropic_api_key}
          onChange={(v) => setForm({ ...form, anthropic_api_key: v })}
          placeholder="sk-ant-..."
        />
        <CredentialField
          label="OpenAI API Key"
          status={config.llm.credentials.openai}
          value={form.openai_api_key}
          onChange={(v) => setForm({ ...form, openai_api_key: v })}
          placeholder="sk-..."
        />
        <CredentialField
          label="Gemini API Key"
          status={config.llm.credentials.gemini}
          value={form.gemini_api_key}
          onChange={(v) => setForm({ ...form, gemini_api_key: v })}
          placeholder="AIza..."
        />
        <Field label="Ollama Host">
          <input
            type="text"
            value={form.ollama_host}
            onChange={(e) => setForm({ ...form, ollama_host: e.target.value })}
            className={inputCls}
            placeholder="http://localhost:11434"
          />
        </Field>
      </div>

      {/* Per-feature overrides */}
      <div className="space-y-3">
        <div>
          <h3 className="text-xs font-medium text-mute uppercase tracking-wide">
            Per-feature overrides
          </h3>
          <p className="text-xs text-ash mt-1">
            Leave provider blank to inherit the default. Setting a provider here
            takes precedence over the default above.
          </p>
        </div>
        {LLM_FEATURES.map((feature) => (
          <FeatureOverrideRow
            key={feature}
            feature={feature}
            override={form.feature_overrides[feature]}
            defaultModels={defaultModels}
            globalDefault={{ provider: form.default_provider, model: form.default_model }}
            onChange={(next) =>
              setForm({
                ...form,
                feature_overrides: {
                  ...form.feature_overrides,
                  [feature]: next,
                },
              })
            }
          />
        ))}
      </div>
    </section>
  )
}

function CredentialField({
  label,
  status,
  value,
  onChange,
  placeholder,
}: {
  label: string
  status: { configured: boolean; length: number; source: string }
  value: string | null
  onChange: (v: string | null) => void
  placeholder?: string
}) {
  // Status pill describes what's currently stored — independent of in-progress edits.
  const sourceLabel =
    status.source === 'env'
      ? 'from .env'
      : status.source === 'runtime_config'
        ? 'stored'
        : 'not set'
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="block text-xs text-mute font-medium uppercase tracking-wide">
          {label}
        </label>
        <span
          className={`text-[10px] uppercase tracking-wide ${
            status.configured ? 'text-accent-green' : 'text-ash'
          }`}
        >
          {status.configured ? `✓ ${sourceLabel}` : sourceLabel}
        </span>
      </div>
      <input
        type="password"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' && value === null ? null : e.target.value)}
        className={inputCls}
        placeholder={status.configured ? '•••• (leave blank to keep existing)' : placeholder}
      />
      {value !== null && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="mt-1 text-[10px] text-mute hover:text-ink"
        >
          Discard change
        </button>
      )}
    </div>
  )
}

function FeatureOverrideRow({
  feature,
  override,
  defaultModels,
  globalDefault,
  onChange,
}: {
  feature: LLMFeature
  override: FeatureOverride | undefined
  defaultModels: Record<ProviderName, string>
  globalDefault: { provider: ProviderName; model: string }
  onChange: (next: FeatureOverride) => void
}) {
  const providerValue = override?.provider ?? ''
  const effectiveProvider = (override?.provider ?? globalDefault.provider) as ProviderName

  const modelPlaceholder = useMemo(() => {
    if (override?.provider) return defaultModels[override.provider]
    return globalDefault.model
  }, [override?.provider, defaultModels, globalDefault.model])

  return (
    <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr] gap-2 items-start">
      <div className="text-sm text-ink pt-2">{LLM_FEATURE_LABELS[feature]}</div>
      <select
        value={providerValue}
        onChange={(e) =>
          onChange({
            ...override,
            provider: (e.target.value || undefined) as ProviderName | undefined,
            // Reset model so we don't ship a Claude id to OpenAI by accident.
            model: override?.model && providerValue === e.target.value ? override.model : undefined,
          })
        }
        className={inputCls}
      >
        <option value="">Inherit ({PROVIDER_LABELS[globalDefault.provider]})</option>
        {PROVIDERS.map((p) => (
          <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
        ))}
      </select>
      <input
        type="text"
        value={override?.model ?? ''}
        onChange={(e) => onChange({ ...override, model: e.target.value || undefined })}
        className={inputCls}
        placeholder={`Model (default: ${modelPlaceholder})`}
        title={`Active provider: ${PROVIDER_LABELS[effectiveProvider]}`}
      />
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
