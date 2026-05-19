import ChatContainer from '@/components/chat/ChatContainer'

export const metadata = {
  title: 'Chat | jobbird',
  description: 'Ask questions about your jobs and applications',
}

export default function ChatPage() {
  return (
    <div className="h-screen flex flex-col bg-canvas">
      <header className="bg-surface-soft border-b border-hairline px-6 py-5">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-xl font-semibold text-ink tracking-tight">Chat</h1>
          <p className="text-sm text-mute mt-1">
            Ask jobbird about today&apos;s brief, tracked applications, or sources.
          </p>
        </div>
      </header>
      <ChatContainer />
    </div>
  )
}
