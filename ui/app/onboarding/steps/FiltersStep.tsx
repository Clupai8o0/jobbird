'use client'

import TagInput from '@/components/ui/TagInput'
import type { OnboardingDraft } from '../types'
import {
  BLOCKED_TITLE_SUGGESTIONS,
  BLOCKED_LOCATION_SUGGESTIONS,
  VISA_BLOCK_PATTERN_SUGGESTIONS,
} from '../suggestions'

export default function FiltersStep({
  draft,
  onChange,
}: {
  draft: OnboardingDraft
  onChange: (patch: Partial<OnboardingDraft>) => void
}) {
  const setFilters = (patch: Partial<OnboardingDraft['filters']>) =>
    onChange({ filters: { ...draft.filters, ...patch } })

  return (
    <div className="space-y-6">
      <p className="text-sm text-mute leading-relaxed">
        Anything matching a pattern below is dropped from your daily brief. Substring matching, case-insensitive.
      </p>

      <TagInput
        label="Blocked Job Titles"
        tags={draft.filters.blocked_titles}
        onChange={(tags) => setFilters({ blocked_titles: tags })}
        suggestions={BLOCKED_TITLE_SUGGESTIONS}
      />
      <div className="h-px bg-hairline" />
      <TagInput
        label="Blocked Locations"
        tags={draft.filters.blocked_locations}
        onChange={(tags) => setFilters({ blocked_locations: tags })}
        suggestions={BLOCKED_LOCATION_SUGGESTIONS}
      />
      <div className="h-px bg-hairline" />
      <TagInput
        label="Visa / Clearance Block Patterns"
        tags={draft.filters.visa_block_patterns}
        onChange={(tags) => setFilters({ visa_block_patterns: tags })}
        suggestions={VISA_BLOCK_PATTERN_SUGGESTIONS}
      />
    </div>
  )
}
