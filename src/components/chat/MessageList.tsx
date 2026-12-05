"use client";

import type { RefObject } from "react";
import type { ChatMessage } from "./types";

interface MessageListProps {
  messages: ChatMessage[];
  displayName: string;
  listRef: RefObject<HTMLDivElement | null>;
}

const formatTime = (timestamp: string) =>
  new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

export default function MessageList({
  messages,
  displayName,
  listRef,
}: MessageListProps) {
  return (
    <div className="message-list" ref={listRef}>
      {messages.map((entry) => {
        const isOwnMessage = entry.user === displayName;
        const isSystemMessage = entry.user === "System";

        return (
          <article
            key={entry.id}
            className={`message-row${isOwnMessage ? " own" : ""}${isSystemMessage ? " system" : ""}`}
          >
            <div className="message-bubble">
              <div className="message-header">
                <strong>{entry.user}</strong>
                <span>{formatTime(entry.timestamp)}</span>
              </div>
              <p>{entry.text}</p>
            </div>
          </article>
        );
      })}
    </div>
  );
}
