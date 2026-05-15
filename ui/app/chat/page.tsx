import ChatContainer from "@/components/chat/ChatContainer";

export const metadata = {
  title: "Chat | jobbird",
  description: "Ask questions about your jobs and applications",
};

export default function ChatPage() {
  return (
    <div className="h-screen flex flex-col">
      <div className="bg-white border-b p-4">
        <h1 className="text-2xl font-bold">Chat Assistant</h1>
        <p className="text-gray-600 text-sm">
          Ask Claude about your jobs, applications, and pipeline
        </p>
      </div>
      <ChatContainer />
    </div>
  );
}
