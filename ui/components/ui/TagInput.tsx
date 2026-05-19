'use client'

import { useEffect, useRef, useState } from 'react'
import { X, Plus } from 'lucide-react'

export default function TagInput({
  label,
  tags,
  onChange,
  suggestions = [],
}: {
  label: string
  tags: string[]
  onChange: (tags: string[]) => void
  suggestions?: string[]
}) {
  const [input, setInput] = useState('')
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = suggestions.filter(
    (s) =>
      s.toLowerCase().includes(input.toLowerCase()) &&
      !tags.includes(s) &&
      input.trim() !== '',
  )

  function addTag(value: string = input) {
    const trimmed = value.trim()
    if (trimmed && !tags.includes(trimmed)) {
      onChange([...tags, trimmed])
      setInput('')
      setCursor(-1)
      setOpen(false)
    }
  }

  function removeTag(tag: string) {
    onChange(tags.filter((t) => t !== tag))
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(c + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(c - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (cursor >= 0 && filtered[cursor]) {
        addTag(filtered[cursor])
      } else {
        addTag()
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      setCursor(-1)
    }
  }

  useEffect(() => {
    setOpen(filtered.length > 0)
    setCursor(-1)
  }, [input, filtered.length])

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setCursor(-1)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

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
      <div className="relative flex gap-2" ref={containerRef}>
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => { if (filtered.length > 0) setOpen(true) }}
            placeholder="Add new…"
            className="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-1.5 text-sm text-ink placeholder:text-ash focus:outline-none focus:border-hairline-strong"
          />
          {open && filtered.length > 0 && (
            <ul
              className="absolute left-0 top-full mt-1 z-50 w-full max-h-52 overflow-y-auto rounded-md border border-hairline bg-surface-card shadow-lg"
              role="listbox"
            >
              {filtered.map((s, i) => (
                <li
                  key={s}
                  role="option"
                  aria-selected={i === cursor}
                  onMouseDown={(e) => { e.preventDefault(); addTag(s) }}
                  onMouseEnter={() => setCursor(i)}
                  className={`px-3 py-2 text-sm cursor-pointer transition-colors ${
                    i === cursor
                      ? 'bg-surface-strong text-ink'
                      : 'text-body hover:bg-surface-strong'
                  }`}
                >
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          onClick={() => addTag()}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-surface-elevated text-sm text-ink rounded-md hover:bg-surface-card border border-hairline transition-colors"
        >
          <Plus size={13} />
          Add
        </button>
      </div>
    </div>
  )
}
