"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { io, Socket } from "socket.io-client";
import CallPanel from "@/components/CallPanel";
import { useRoomCall } from "@/lib/useRoomCall";
import "@/app/page.css";

interface ChatMessage {
  id: string;
  user: string;
  text: string;
  timestamp: string;
}

interface ChatRoom {
  id: string;
  name: string;
  isOwner: boolean;
}

let socket: Socket | null = null;

export default function ChatApp({ roomId }: { roomId?: string }) {
  const [displayName, setDisplayName] = useState("Guest");
  const [draftName, setDraftName] = useState("Guest");
  const [roomName, setRoomName] = useState("");
  const [memberUsername, setMemberUsername] = useState("");
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [serverNotice, setServerNotice] = useState("");
  const [isConnected, setIsConnected] = useState(false);
  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);
  const [connectionStatusHost, setConnectionStatusHost] =
    useState<HTMLElement | null>(null);
  const [profileMenuHost, setProfileMenuHost] = useState<HTMLElement | null>(
    null,
  );
  const messageListRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDetailsElement>(null);
  const call = useRoomCall(socketInstance, activeRoom?.id ?? null);
  const router = useRouter();

  useEffect(() => {
    const messageList = messageListRef.current;
    if (messageList) {
      messageList.scrollTop = messageList.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (!roomId || activeRoom?.id === roomId || !isConnected || !roomsLoaded) {
      return;
    }

    if (rooms.some((room) => room.id === roomId)) {
      socket?.emit("chat:switch-room", roomId);
      setServerNotice("");
    } else {
      setServerNotice("You are not a member of that group.");
    }
  }, [activeRoom?.id, isConnected, roomId, rooms, roomsLoaded]);

  useEffect(() => {
    setConnectionStatusHost(document.getElementById("connection-status-slot"));
    setProfileMenuHost(document.getElementById("profile-menu-slot"));
  }, []);

  useEffect(() => {
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }

      const profileMenu = profileMenuRef.current;
      if (
        profileMenu?.open &&
        !profileMenu.contains(target)
      ) {
        profileMenu.open = false;
      }

      document
        .querySelectorAll<HTMLDetailsElement>("details.chat-menu[open]")
        .forEach((chatMenu) => {
          if (!chatMenu.contains(target)) {
            chatMenu.open = false;
          }
        });
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, []);

  useEffect(() => {
    socket = io({
      transports: ["websocket"],
    });
    setSocketInstance(socket);

    socket.on("connect", () => {
      setIsConnected(true);
    });

    socket.on("disconnect", () => {
      setIsConnected(false);
    });

    socket.on("chat:rooms", (availableRooms: ChatRoom[]) => {
      setRooms(availableRooms);
      setRoomsLoaded(true);
      if (availableRooms.length === 0) {
        setActiveRoom(null);
        setMessages([]);
      }
    });

    socket.on("chat:group-left", (groupId: string) => {
      setRooms((currentRooms) =>
        currentRooms.filter((room) => room.id !== groupId),
      );
    });

    socket.on("chat:identity", (username: string) => {
      setDisplayName(username);
      setDraftName(username);
    });

    socket.on("chat:room", (nextRoom: ChatRoom | null) => {
      setActiveRoom(nextRoom);
      if (!nextRoom) {
        setMessages([]);
        if (roomId) {
          router.replace("/");
        }
      }
    });

    socket.on("chat:history", (history: ChatMessage[]) => {
      setMessages(history);
    });

    socket.on("chat:message", (incomingMessage: ChatMessage) => {
      setMessages((currentMessages) => [...currentMessages, incomingMessage]);
    });

    socket.on("chat:error", (notice: string) => {
      setServerNotice(notice);
    });

    socket.on("chat:notice", (notice: string) => {
      setServerNotice(notice);
    });

    return () => {
      socket?.disconnect();
      socket = null;
      setSocketInstance(null);
    };
  }, [roomId, router]);

  const presenceLabel = useMemo(() => {
    if (isConnected) {
      return "Live now";
    }

    return "Reconnecting";
  }, [isConnected]);

  const handleNameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = draftName.trim() || "Guest";

    if (socket?.connected) {
      socket.emit("chat:join", nextName);
    }
  };

  const handleCreateGroup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextRoomName = roomName.trim();

    if (!nextRoomName || !socket?.connected) {
      return;
    }

    socket.emit("chat:create-room", nextRoomName);
    setRoomName("");
    setServerNotice("");
  };

  const handleAddMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const username = memberUsername.trim();

    if (!username || !activeRoom || !socket?.connected) {
      return;
    }

    socket.emit("chat:add-member", {
      roomId: activeRoom.id,
      username,
    });
    setMemberUsername("");
    setServerNotice("");
  };

  const handleLeaveGroup = () => {
    if (!socket?.connected || !activeRoom) {
      return;
    }

    socket.emit("chat:leave-group", activeRoom.id);
    setServerNotice("");
  };

  const handleMessageSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedMessage = message.trim();

    if (!trimmedMessage || !socket) {
      return;
    }

    socket.emit("chat:message", {
      user: displayName,
      text: trimmedMessage,
    });

    setMessage("");
  };

  const lastMessage = messages[messages.length - 1];

  const formatTime = (timestamp: string) =>
    new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className={`chat-shell${roomId ? " chat-shell-room" : ""}`}>
      <section
        className={`chat-layout${roomId ? " chat-layout-room" : " chat-layout-empty"}`}
      >
        {!roomId && (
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
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <circle cx="12" cy="5" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="12" cy="19" r="1.8" />
                    </svg>
                  </summary>
                  <div className="chat-menu-panel">
                    <form className="stack-form" onSubmit={handleCreateGroup}>
                      <label htmlFor="room-name">New group name</label>
                      <input
                        id="room-name"
                        value={roomName}
                        onChange={(event) => setRoomName(event.target.value)}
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
              <p>
                Create a group and add members. Only group members can see it.
              </p>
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
        )}

        {!roomId && call.incomingRing && call.status === "idle" && (
          <div className="call-ring" role="alert">
            <span>
              <strong>{call.incomingRing.user}</strong> started a call in{" "}
              {call.incomingRing.roomName}.
            </span>
            <div className="call-ring-actions">
              <button
                className="button"
                type="button"
                onClick={() => void call.join()}
              >
                Join
              </button>
              <button
                className="call-control"
                type="button"
                onClick={call.dismissRing}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {roomId && activeRoom?.id === roomId && (
          <section className="card chat-card transcript-panel">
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
                <h2>{activeRoom.name}</h2>
              </div>
              <div className="transcript-actions">
                {lastMessage && (
                  <span className="message-meta">
                    Last event at {formatTime(lastMessage.timestamp)}
                  </span>
                )}
                {call.status === "idle" && (
                  <button
                    className="button call-start"
                    type="button"
                    onClick={() => void call.join()}
                    disabled={!isConnected}
                  >
                    {call.roomCallCount > 0
                      ? `Join call (${call.roomCallCount})`
                      : "Start call"}
                  </button>
                )}
                {activeRoom && (
                  <button
                    className="call-control leave"
                    type="button"
                    onClick={handleLeaveGroup}
                    disabled={!isConnected}
                  >
                    Leave group
                  </button>
                )}
                {call.status === "joining" && (
                  <span className="message-meta">Connecting call…</span>
                )}
                {activeRoom.isOwner && (
                  <details className="chat-menu">
                    <summary
                      className="chat-menu-trigger"
                      aria-label="Group options"
                      title="Group options"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <circle cx="12" cy="5" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="12" cy="19" r="1.8" />
                      </svg>
                    </summary>
                    <div className="chat-menu-panel">
                      <form
                        className="stack-form member-form"
                        onSubmit={handleAddMember}
                      >
                        <label htmlFor="member-username">
                          Add member by username
                        </label>
                        <div className="member-form-row">
                          <input
                            id="member-username"
                            value={memberUsername}
                            onChange={(event) =>
                              setMemberUsername(event.target.value)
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

            {call.incomingRing && call.status === "idle" && (
              <div className="call-ring" role="alert">
                <span>
                  <strong>{call.incomingRing.user}</strong> started a call in{" "}
                  {call.incomingRing.roomName}.
                </span>
                <div className="call-ring-actions">
                  <button
                    className="button"
                    type="button"
                    onClick={() => void call.join()}
                  >
                    Join
                  </button>
                  <button
                    className="call-control"
                    type="button"
                    onClick={call.dismissRing}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {call.error && (
              <p className="notice-text" role="alert">
                {call.error}{" "}
                <button
                  className="link-button"
                  type="button"
                  onClick={call.clearError}
                >
                  Dismiss
                </button>
              </p>
            )}

            {call.status === "in-call" && (
              <CallPanel
                displayName={displayName}
                localStream={call.localStream}
                peers={call.peers}
                audioEnabled={call.audioEnabled}
                videoEnabled={call.videoEnabled}
                hasCamera={call.hasCamera}
                onToggleMic={call.toggleMic}
                onToggleCamera={call.toggleCamera}
                onLeave={call.leave}
              />
            )}

            <div className="message-list" ref={messageListRef}>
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
            <form className="composer" onSubmit={handleMessageSubmit}>
              <input
                aria-label="Type a message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Write a message"
              />
              <button className="button" type="submit" disabled={!isConnected}>
                Send
              </button>
            </form>
          </section>
        )}
        {roomId && activeRoom?.id !== roomId && (
          <section className="card chat-card transcript-panel">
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
            <p>{serverNotice || "Loading group chat..."}</p>
          </section>
        )}
      </section>
      {connectionStatusHost &&
        createPortal(
          <div
            className={`nav-connection-status${isConnected ? " connected" : ""}`}
            role="status"
            aria-live="polite"
          >
            <span className="connection-status-indicator" aria-hidden="true" />
            <span className="nav-connection-label">{presenceLabel}</span>
          </div>,
          connectionStatusHost,
        )}
      {profileMenuHost &&
        createPortal(
          <details className="profile-menu" ref={profileMenuRef}>
            <summary className="profile-menu-trigger">
              <span className="profile-avatar" aria-hidden="true">
                {displayName.charAt(0).toUpperCase()}
              </span>
              <span>{displayName}</span>
            </summary>
            <div className="profile-menu-panel">
              <h2>Profile</h2>
              <form className="stack-form" onSubmit={handleNameSubmit}>
                <label htmlFor="display-name">User name</label>
                <input
                  id="display-name"
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]+"
                  placeholder="Your username"
                />
                <button className="button" type="submit">
                  Update name
                </button>
              </form>
            </div>
          </details>,
          profileMenuHost,
        )}
    </div>
  );
}
