'use client'

import { useEffect, useState, useCallback } from 'react'
import { getFilters, updateFilters } from '@/lib/api'
import type { FilterRules } from '@/lib/types'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import Toast from '@/components/ui/Toast'
import Button from '@/components/ui/Button'
import TagInput from '@/components/ui/TagInput'

export default function FiltersTab() {
  const [filters, setFilters] = useState<FilterRules | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await getFilters()
      setFilters(data)
    } catch {
      setToast({ message: 'Failed to load filters', type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave() {
    if (!filters) return
    setSaving(true)
    try {
      const updated = await updateFilters(filters)
      setFilters(updated)
      setToast({ message: 'Filters saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save filters', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="flex justify-center py-12"><LoadingSpinner /></div>
  if (!filters) return <p className="text-accent-red text-sm">Failed to load filters.</p>

  return (
    <div className="space-y-6 max-w-lg">
      <TagInput
        label="Blocked Job Titles"
        tags={filters.blocked_titles}
        onChange={(tags) => setFilters({ ...filters, blocked_titles: tags })}
      />
      <div className="h-px bg-hairline" />
      <TagInput
        label="Blocked Locations"
        tags={filters.blocked_locations}
        onChange={(tags) => setFilters({ ...filters, blocked_locations: tags })}
      />
      <div className="h-px bg-hairline" />
      <TagInput
        label="Visa/Clearance Block Patterns"
        tags={filters.visa_block_patterns}
        onChange={(tags) => setFilters({ ...filters, visa_block_patterns: tags })}
      />

      <Button variant="primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Filters'}
      </Button>

      {toast && (
        <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
      )}
    </div>
  )
}
