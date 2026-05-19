'use client'

import React, { useState, useRef } from 'react'
import { ArrowUp } from 'lucide-react'

interface InputBoxProps {
  onSend: (message: string) => void
  disabled: boolean
}

export default function InputBox({ onSend, disabled }: InputBoxProps) {
  const [input, setInput] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (input.trim() && !disabled) {
      onSend(input)
      setInput('')
      inputRef.current?.focus()
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit(e as unknown as React.FormEvent)
    }
  }

  const canSend = input.trim().length > 0 && !disabled

  return (
    <form
      onSubmit={handleSubmit}
      className={`flex items-end gap-2 bg-canvas border rounded-xl pl-4 pr-2 py-2 shadow-clay transition-[border-color,box-shadow] duration-200 ${
        focused ? 'border-brand-pink' : 'border-hairline'
      }`}
    >
      <textarea
        ref={inputRef}
        rows={1}
        placeholder="Ask about jobs, internships, or your applications…"
        value={input}
        onChange={(e) => {
          setInput(e.target.value)
          const el = e.target
          el.style.height = 'auto'
          el.style.height = Math.min(el.scrollHeight, 200) + 'px'
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        disabled={disabled}
        className="flex-1 resize-none bg-transparent text-ink placeholder:text-ash text-sm leading-relaxed focus:outline-none disabled:opacity-50 py-1.5 max-h-[200px]"
      />
      <button
        type="submit"
        disabled={!canSend}
        aria-label="Send message"
        className={`shrink-0 w-9 h-9 rounded-full inline-flex items-center justify-center clay-button ${
          canSend
            ? 'bg-primary text-on-primary hover:bg-primary-active'
            : 'bg-surface-card text-ash cursor-not-allowed'
        }`}
      >
        <ArrowUp size={16} strokeWidth={2.5} />
      </button>
    </form>
  )
}
