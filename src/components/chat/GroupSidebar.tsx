"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import type { ChatRoom } from "./types";

interface GroupSidebarProps {
  rooms: ChatRoom[];
  roomName: string;
  isConnected: boolean;
  serverNotice: string;
  onRoomNameChange: (value: string) => void;
  onCreateRoom: (event: FormEvent<HTMLFormElement>) => void;
}

export default function GroupSidebar({
  rooms,
  roomName,
  isConnected,
  serverNotice,
  onRoomNameChange,
  onCreateRoom,
}: GroupSidebarProps) {
  return (
    <aside className="sidebar-panel">
      <div className="card chat-card accent-card">
        <div className="group-list-header">
          <h2>Groups</h2>
          <details className="chat-menu">
            <summary
              className="chat-menu-trigger"
              aria-label="Group menu"
              title="Group menu"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </summary>
            <div className="chat-menu-panel">
              <form className="stack-form" onSubmit={onCreateRoom}>
                <label htmlFor="room-name">New group name</label>
                <input
                  id="room-name"
                  value={roomName}
                  onChange={(event) => onRoomNameChange(event.target.value)}
                  maxLength={40}
                  placeholder="Group name"
                />
                <button
                  className="button"
                  type="submit"
                  disabled={!isConnected}
                >
                  Create group
                </button>
              </form>
            </div>
          </details>
        </div>
        <p>Create a group and add members. Only group members can see it.</p>
        <div className="room-list">
          {rooms.map((room) => (
            <Link
              key={room.id}
              className="room-button"
              href={`/groups/${encodeURIComponent(room.id)}`}
            >
              {room.name}
            </Link>
          ))}
        </div>
        {serverNotice && <p className="notice-text">{serverNotice}</p>}
      </div>
    </aside>
  );
}
