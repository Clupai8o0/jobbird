'use client'

import React, { useState, useRef, useEffect } from 'react'
import { sendChatMessage } from '@/lib/api'
import { Sparkles } from 'lucide-react'
import MessageList from './MessageList'
import InputBox from './InputBox'
import RateLimitIndicator from './RateLimitIndicator'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

export default function ChatContainer() {
  const [messages, setMessages] = useState<Message[]>([])
  const [sessionId, setSessionId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toolCallsRemaining, setToolCallsRemaining] = useState(30)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSessionId(`session-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSendMessage = async (userMessage: string) => {
    if (!userMessage.trim() || isLoading) return
    setError(null)
    setMessages((prev) => [...prev, { role: 'user', content: userMessage }])
    setIsLoading(true)

    try {
      const response = await sendChatMessage({
        message: userMessage,
        session_id: sessionId,
      })
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: response.response },
      ])
      setToolCallsRemaining(response.tool_calls_remaining)
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Unknown error occurred'
      if (errorMsg.includes('429')) {
        setError('Rate limit exceeded. Please refresh the page to continue.')
      } else {
        setError(errorMsg)
      }
      setMessages((prev) => prev.slice(0, -1))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-canvas">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-4xl mx-auto space-y-4">
          {messages.length === 0 && !error && (
            <div className="flex flex-col items-center justify-center text-center py-16 px-6">
              <div className="w-14 h-14 rounded-full bg-brand-mint flex items-center justify-center shadow-clay mb-4">
                <Sparkles size={22} className="text-ink" strokeWidth={2} />
              </div>
              <h2 className="text-lg font-semibold text-ink mb-1">
                Ask jobbird anything
              </h2>
              <p className="text-sm text-mute max-w-md">
                Try: <em>which roles in today&apos;s brief support 485?</em> or{' '}
                <em>what changed in my tracker this week?</em>
              </p>
            </div>
          )}

          {error && (
            <div className="bg-accent-red-soft border border-accent-red text-accent-red px-4 py-3 rounded-md text-sm">
              {error}
            </div>
          )}

          <MessageList messages={messages} isLoading={isLoading} />
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-hairline bg-surface-soft px-4 sm:px-6 py-4">
        <div className="max-w-4xl mx-auto">
          <RateLimitIndicator remaining={toolCallsRemaining} />
          <InputBox onSend={handleSendMessage} disabled={isLoading} />
        </div>
      </div>
    </div>
  )
}
