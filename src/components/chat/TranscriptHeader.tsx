"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import type { ChatRoom } from "./types";

interface TranscriptHeaderProps {
  room: ChatRoom;
  lastEventTime: string | null;
  isConnected: boolean;
  callStatus: "idle" | "joining" | "in-call";
  roomCallCount: number;
  memberUsername: string;
  serverNotice: string;
  onMemberUsernameChange: (value: string) => void;
  onAddMember: (event: FormEvent<HTMLFormElement>) => void;
  onJoinCall: () => void;
  onLeaveGroup: () => void;
}

export default function TranscriptHeader({
  room,
  lastEventTime,
  isConnected,
  callStatus,
  roomCallCount,
  memberUsername,
  serverNotice,
  onMemberUsernameChange,
  onAddMember,
  onJoinCall,
  onLeaveGroup,
}: TranscriptHeaderProps) {
  return (
    <div className="transcript-header">
      <div className="transcript-title">
        <Link className="back-to-groups" href="/">
          <svg
            className="back-to-groups-icon"
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </Link>
        <h2>{room.name}</h2>
      </div>
      <div className="transcript-actions">
        {lastEventTime && (
          <span className="message-meta">Last event at {lastEventTime}</span>
        )}
        {callStatus === "idle" && (
          <button
            className="button call-start"
            type="button"
            onClick={onJoinCall}
            disabled={!isConnected}
          >
            {roomCallCount > 0
              ? `Join call (${roomCallCount})`
              : "Start call"}
          </button>
        )}
        <button
          className="call-control leave"
          type="button"
          onClick={onLeaveGroup}
          disabled={!isConnected}
        >
          Leave group
        </button>
        {callStatus === "joining" && (
          <span className="message-meta">Connecting call…</span>
        )}
        {room.isOwner && (
          <details className="chat-menu">
            <summary
              className="chat-menu-trigger"
              aria-label="Group options"
              title="Group options"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </summary>
            <div className="chat-menu-panel">
              <form
                className="stack-form member-form"
                onSubmit={onAddMember}
              >
                <label htmlFor="member-username">Add member by username</label>
                <div className="member-form-row">
                  <input
                    id="member-username"
                    value={memberUsername}
                    onChange={(event) =>
                      onMemberUsernameChange(event.target.value)
                    }
                    minLength={3}
                    maxLength={24}
                    pattern="[A-Za-z0-9_]+"
                    placeholder="username"
                    required
                  />
                  <button
                    className="button"
                    type="submit"
                    disabled={!isConnected}
                  >
                    Add member
                  </button>
                </div>
              </form>
              {serverNotice && (
                <p className="notice-text" role="status">
                  {serverNotice}
                </p>
              )}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
