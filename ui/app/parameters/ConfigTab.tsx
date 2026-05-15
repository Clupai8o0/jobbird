'use client'

import { useEffect, useState, useCallback } from 'react'
import { getConfig, updateConfig } from '@/lib/api'
import type { Config } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import Button from '@/components/ui/Button'

export default function ConfigTab() {
  const [config, setConfig] = useState<Config | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await getConfig()
      setConfig(data)
    } catch {
      setToast({ message: 'Failed to load config', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave() {
    if (!config) return
    setSaving(true)
    try {
      const updated = await updateConfig(config)
      setConfig(updated)
      setToast({ message: 'Configuration saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save config', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-12"><LoadingSpinner /></div>
  if (!config) return <p className="text-accent-red text-sm">Failed to load configuration.</p>

  return (
    <div className="space-y-6 max-w-lg">
      <div className="space-y-4">
        <div>
          <label className="block text-xs text-mute mb-1.5 font-medium uppercase tracking-wide">
            Vault Path
          </label>
          <input
            type="text"
            value={config.vault_path}
            onChange={(e) => setConfig({ ...config, vault_path: e.target.value })}
            className="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-sm text-ink placeholder:text-ash focus:outline-none focus:border-hairline-strong"
            placeholder="/path/to/vault"
          />
        </div>

        <div>
          <label className="block text-xs text-mute mb-1.5 font-medium uppercase tracking-wide">
            Claude Model
          </label>
          <select
            value={config.claude_model}
            onChange={(e) => setConfig({ ...config, claude_model: e.target.value })}
            className="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-sm text-ink focus:outline-none focus:border-hairline-strong"
          >
            <option value="claude-sonnet-4-6">claude-sonnet-4-6</option>
            <option value="claude-opus-4-7">claude-opus-4-7</option>
            <option value="claude-haiku-4-5-20251001">claude-haiku-4-5-20251001</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-mute mb-1.5 font-medium uppercase tracking-wide">
            Log Level
          </label>
          <select
            value={config.log_level}
            onChange={(e) => setConfig({ ...config, log_level: e.target.value })}
            className="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-sm text-ink focus:outline-none focus:border-hairline-strong"
          >
            {['DEBUG', 'INFO', 'WARNING', 'ERROR'].map((lvl) => (
              <option key={lvl} value={lvl}>{lvl}</option>
            ))}
          </select>
        </div>
      </div>

      <Button variant="primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Configuration'}
      </Button>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}
