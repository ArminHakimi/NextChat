"use client";

import type { FormEvent } from "react";

interface ChatComposerProps {
  message: string;
  isConnected: boolean;
  onMessageChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export default function ChatComposer({
  message,
  isConnected,
  onMessageChange,
  onSubmit,
}: ChatComposerProps) {
  return (
    <form className="composer" onSubmit={onSubmit}>
      <input
        aria-label="Type a message"
        value={message}
        onChange={(event) => onMessageChange(event.target.value)}
        placeholder="Write a message"
      />
      <button className="button" type="submit" disabled={!isConnected}>
        Send
      </button>
    </form>
  );
}
