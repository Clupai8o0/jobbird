"use client";

import React, { useState, useRef, useEffect } from "react";
import { sendChatMessage, ChatResponse } from "@/lib/api";
import MessageList from "./MessageList";
import InputBox from "./InputBox";
import RateLimitIndicator from "./RateLimitIndicator";

interface Message {
  role: "user" | "assistant";
  content: string;
}

export default function ChatContainer() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toolCallsRemaining, setToolCallsRemaining] = useState(30);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Generate session ID on mount
  useEffect(() => {
    setSessionId(`session-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  }, []);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (userMessage: string) => {
    if (!userMessage.trim() || isLoading) return;

    setError(null);
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setIsLoading(true);

    try {
      const response = await sendChatMessage({
        message: userMessage,
        session_id: sessionId,
      });

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: response.response },
      ]);

      setToolCallsRemaining(response.tool_calls_remaining);
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : "Unknown error occurred";

      if (errorMsg.includes("429")) {
        setError("Rate limit exceeded. Please refresh the page to continue.");
      } else {
        setError(errorMsg);
      }

      // Remove the user message on error
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50">
        {messages.length === 0 && !error && (
          <div className="flex items-center justify-center h-full text-gray-400">
            <p>Start a conversation. Ask about jobs, internships, or your applications.</p>
          </div>
        )}

        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
            {error}
          </div>
        )}

        <MessageList messages={messages} isLoading={isLoading} />
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t bg-white p-4">
        <RateLimitIndicator remaining={toolCallsRemaining} />
        <InputBox onSend={handleSendMessage} disabled={isLoading} />
      </div>
    </div>
  );
}
