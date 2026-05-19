import React from 'react'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

interface MessageListProps {
  messages: Message[]
  isLoading: boolean
}

export default function MessageList({ messages, isLoading }: MessageListProps) {
  return (
    <div className="space-y-3">
      {messages.map((msg, idx) => {
        const isUser = msg.role === 'user'
        return (
          <div
            key={idx}
            className={`flex ${isUser ? 'justify-end' : 'justify-start'} ${
              isUser ? 'anim-bubble-right' : 'anim-bubble-left'
            }`}
          >
            <div
              className={`max-w-md lg:max-w-2xl px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-clay ${
                isUser
                  ? 'bg-primary text-on-primary rounded-br-md'
                  : 'bg-surface-card text-ink border border-hairline rounded-bl-md'
              }`}
            >
              <p className="whitespace-pre-wrap m-0">{msg.content}</p>
            </div>
          </div>
        )
      })}

      {isLoading && (
        <div className="flex justify-start anim-bubble-left">
          <div className="bg-surface-card border border-hairline px-4 py-3 rounded-2xl rounded-bl-md shadow-clay">
            <span className="typing-dots">
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
