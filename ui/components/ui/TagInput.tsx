'use client'

import { useState } from 'react'
import { X, Plus } from 'lucide-react'

export default function TagInput({
  label,
  tags,
  onChange,
}: {
  label: string
  tags: string[]
  onChange: (tags: string[]) => void
}) {
  const [input, setInput] = useState('')

  function addTag() {
    const trimmed = input.trim()
    if (trimmed && !tags.includes(trimmed)) {
      onChange([...tags, trimmed])
      setInput('')
    }
  }

  function removeTag(tag: string) {
    onChange(tags.filter((t) => t !== tag))
  }

  return (
    <div>
      <p className="text-xs text-mute uppercase tracking-wide font-medium mb-2">{label}</p>
      <div className="flex flex-wrap gap-2 mb-2">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-card text-xs text-body border border-hairline"
          >
            {tag}
            <button
              onClick={() => removeTag(tag)}
              className="text-ash hover:text-accent-red transition-colors"
              aria-label={`Remove ${tag}`}
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); addTag() }
          }}
          placeholder="Add new..."
          className="flex-1 bg-surface-elevated border border-hairline rounded-md px-3 py-1.5 text-sm text-ink placeholder:text-ash focus:outline-none focus:border-hairline-strong"
        />
        <button
          onClick={addTag}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-surface-elevated text-sm text-ink rounded-md hover:bg-surface-card border border-hairline transition-colors"
        >
          <Plus size={13} />
          Add
        </button>
      </div>
    </div>
  )
}
