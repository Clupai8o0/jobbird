'use client'

import { useState } from 'react'
import { Send, ExternalLink, Loader2 } from 'lucide-react'
import { askMarketInsight } from '@/lib/api'
import type { InsightAskResponse } from '@/lib/types'

export default function InsightAskBox() {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<InsightAskResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const q = question.trim()
    if (!q || loading) return
    setError(null)
    setLoading(true)
    try {
      const res = await askMarketInsight(q)
      setAnswer(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-surface border border-hairline rounded-lg p-4">
      <div className="flex items-center gap-2 mb-3">
        <h3 className="text-sm font-medium text-ink">Ask a follow-up</h3>
        <span className="text-xs text-mute">
          e.g. <em>&ldquo;is .NET hiring in Melbourne?&rdquo;</em>
        </span>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder="Ask about a skill, company, or location…"
          disabled={loading}
          className="flex-1 bg-surface-soft border border-hairline rounded-md px-3 py-2 text-sm text-ink placeholder:text-ash focus:outline-none focus:ring-1 focus:ring-brand-pink"
        />
        <button
          onClick={submit}
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-sm font-medium clay-button disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          Ask
        </button>
      </div>

      {error && (
        <p className="mt-3 text-xs text-accent-red">{error}</p>
      )}

      {answer && (
        <div className="mt-4 p-3 bg-surface-soft rounded-md border border-hairline">
          <p className="text-xs text-mute mb-1">
            <strong className="text-ink">Q:</strong> {answer.question}
          </p>
          <p className="text-sm text-body leading-relaxed whitespace-pre-wrap">
            {answer.answer}
          </p>
          {answer.sources.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {answer.sources.map((src, i) => {
                let host = src
                try {
                  host = new URL(src).hostname.replace(/^www\./, '')
                } catch {
                  /* ignore */
                }
                return (
                  <a
                    key={i}
                    href={src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] text-ash hover:text-body transition-colors"
                  >
                    <ExternalLink size={10} />
                    {host}
                  </a>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
