"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { io, Socket } from "socket.io-client";
import CallPanel from "@/components/CallPanel";
import { useRoomCall } from "@/lib/useRoomCall";
import "@/app/page.css";
import GroupSidebar from "@/components/chat/GroupSidebar";
import IncomingCallRing from "@/components/chat/IncomingCallRing";
import TranscriptHeader from "@/components/chat/TranscriptHeader";
import MessageList from "@/components/chat/MessageList";
import ChatComposer from "@/components/chat/ChatComposer";
import ProfileMenu from "@/components/chat/ProfileMenu";
import ConnectionStatus from "@/components/chat/ConnectionStatus";
import type { ChatMessage, ChatRoom } from "@/components/chat/types";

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
  const lastEventTime = lastMessage
    ? new Date(lastMessage.timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className={`chat-shell${roomId ? " chat-shell-room" : ""}`}>
      <section
        className={`chat-layout${roomId ? " chat-layout-room" : " chat-layout-empty"}`}
      >
        {!roomId && (
          <GroupSidebar
            rooms={rooms}
            roomName={roomName}
            isConnected={isConnected}
            serverNotice={serverNotice}
            onRoomNameChange={setRoomName}
            onCreateRoom={handleCreateGroup}
          />
        )}

        {!roomId && call.incomingRing && call.status === "idle" && (
          <IncomingCallRing
            ring={call.incomingRing}
            onJoin={() => void call.join()}
            onDismiss={call.dismissRing}
          />
        )}

        {roomId && activeRoom?.id === roomId && (
          <section className="card chat-card transcript-panel">
            <TranscriptHeader
              room={activeRoom}
              lastEventTime={lastEventTime}
              isConnected={isConnected}
              callStatus={call.status}
              roomCallCount={call.roomCallCount}
              memberUsername={memberUsername}
              serverNotice={serverNotice}
              onMemberUsernameChange={setMemberUsername}
              onAddMember={handleAddMember}
              onJoinCall={() => void call.join()}
              onLeaveGroup={handleLeaveGroup}
            />

            {call.incomingRing && call.status === "idle" && (
              <IncomingCallRing
                ring={call.incomingRing}
                onJoin={() => void call.join()}
                onDismiss={call.dismissRing}
              />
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

            <MessageList
              messages={messages}
              displayName={displayName}
              listRef={messageListRef}
            />
            <ChatComposer
              message={message}
              isConnected={isConnected}
              onMessageChange={setMessage}
              onSubmit={handleMessageSubmit}
            />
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
          <ConnectionStatus isConnected={isConnected} />,
          connectionStatusHost,
        )}
      {profileMenuHost &&
        createPortal(
          <ProfileMenu
            displayName={displayName}
            draftName={draftName}
            menuRef={profileMenuRef}
            onDraftNameChange={setDraftName}
            onSubmit={handleNameSubmit}
          />,
          profileMenuHost,
        )}
    </div>
  );
}
