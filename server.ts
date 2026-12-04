import { createServer } from "node:http";
import next from "next";
import { Server } from "socket.io";
import {
  getAuthConfig,
  getSessionUserId,
} from "./src/lib/auth";
import {
  addGroupMember,
  ChatGroup,
  createGroup,
  getGroupForUser,
  getUserById,
  getUserGroups,
  leaveGroup,
  updateUserUsername,
} from "./src/lib/database";

type RoomId = string;

interface ChatMessage {
  id: string;
  user: string;
  text: string;
  timestamp: string;
}

interface ChatRoom {
  id: RoomId;
  name: string;
  ownerId: number;
  history: ChatMessage[];
}

interface RoomSummary {
  id: RoomId;
  name: string;
  isOwner: boolean;
}

interface ChatPayload {
  user?: string;
  text?: string;
}

interface MediaState {
  audio: boolean;
  video: boolean;
}

interface CallParticipant extends MediaState {
  id: string;
  user: string;
}

interface ClientToServerEvents {
  "chat:add-member": (payload: { roomId: string; username: string }) => void;
  "chat:join": (user: string) => void;
  "chat:create-room": (roomName: string) => void;
  "chat:leave-group": (groupId: string) => void;
  "chat:switch-room": (roomId: string) => void;
  "chat:message": (payload: ChatPayload) => void;
  "call:join": (media: MediaState) => void;
  "call:signal": (payload: { to: string; data: unknown }) => void;
  "call:media-state": (media: MediaState) => void;
  "call:leave": () => void;
}

interface ServerToClientEvents {
  "chat:identity": (username: string) => void;
  "chat:history": (history: ChatMessage[]) => void;
  "chat:message": (message: ChatMessage) => void;
  "chat:rooms": (rooms: RoomSummary[]) => void;
  "chat:group-left": (groupId: string) => void;
  "chat:room": (room: RoomSummary | null) => void;
  "chat:error": (message: string) => void;
  "chat:notice": (message: string) => void;
  "call:participants": (participants: CallParticipant[]) => void;
  "call:peer-joined": (participant: CallParticipant) => void;
  "call:peer-left": (id: string) => void;
  "call:peer-media": (participant: CallParticipant) => void;
  "call:signal": (payload: { from: string; data: unknown }) => void;
  "call:ring": (payload: {
    roomId: RoomId;
    roomName: string;
    user: string;
  }) => void;
  "call:state": (payload: { roomId: RoomId; count: number }) => void;
  "call:error": (message: string) => void;
}

interface SocketData {
  user?: string;
  userId?: number;
  roomId?: RoomId;
  callRoomId?: RoomId;
}

type ChatServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

type ChatSocket = import("socket.io").Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const mode = process.argv[2] ?? "dev";
const dev = mode !== "start";
const hostname = "localhost";
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const MAX_HISTORY_PER_ROOM = 30;
const MAX_CALL_PARTICIPANTS = 6;
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

const createSystemMessage = (
  text: string,
  idSuffix = "system",
): ChatMessage => ({
  id: `${Date.now()}-${idSuffix}`,
  user: "System",
  text,
  timestamp: new Date().toISOString(),
});

const rooms = new Map<RoomId, ChatRoom>();
const calls = new Map<RoomId, Map<string, CallParticipant>>();

const chatChannel = (roomId: RoomId): string => `chat:${roomId}`;
const userChannel = (userId: number): string => `user:${userId}`;

const ensureRoom = (group: ChatGroup): ChatRoom => {
  const existingRoom = rooms.get(group.id);
  if (existingRoom) {
    return existingRoom;
  }

  const room: ChatRoom = {
    id: group.id,
    name: group.name,
    ownerId: group.ownerId,
    history: [
      createSystemMessage(`Room ${group.name} is ready.`, `${group.id}-ready`),
    ],
  };
  rooms.set(group.id, room);
  return room;
};

const listRooms = (userId: number): RoomSummary[] =>
  getUserGroups(userId).map((group) => {
    ensureRoom(group);
    return {
      id: group.id,
      name: group.name,
      isOwner: group.isOwner,
    };
  });

const addRoomMessage = (room: ChatRoom, message: ChatMessage): void => {
  room.history.push(message);

  if (room.history.length > MAX_HISTORY_PER_ROOM) {
    room.history.shift();
  }
};

const syncSocketRoomState = (
  socket: ChatSocket,
  room: ChatRoom,
  isOwner: boolean,
): void => {
  socket.emit("chat:room", {
    id: room.id,
    name: room.name,
    isOwner,
  });
  socket.emit("chat:history", room.history);
  socket.emit("call:state", {
    roomId: room.id,
    count: calls.get(room.id)?.size ?? 0,
  });
};

const callChannel = (roomId: RoomId): string => `call:${roomId}`;

const leaveCall = (io: ChatServer, socket: ChatSocket): void => {
  const roomId = socket.data.callRoomId;

  if (!roomId) {
    return;
  }

  socket.data.callRoomId = undefined;
  socket.leave(callChannel(roomId));

  const participants = calls.get(roomId);

  if (!participants?.delete(socket.id)) {
    return;
  }

  if (participants.size === 0) {
    calls.delete(roomId);
  }

  io.to(callChannel(roomId)).emit("call:peer-left", socket.id);
  io.to(chatChannel(roomId)).emit("call:state", {
    roomId,
    count: participants.size,
  });
};

const moveSocketToRoom = (
  io: ChatServer,
  socket: ChatSocket,
  nextRoom: ChatRoom,
): void => {
  const userId = socket.data.userId;
  if (!userId || !getGroupForUser(userId, nextRoom.id)) {
    socket.emit("chat:error", "You are not a member of that group.");
    return;
  }

  const currentRoomId = socket.data.roomId || "";
  const currentRoom = rooms.get(currentRoomId);
  const user = socket.data.user || "Guest";

  if (currentRoom?.id === nextRoom.id) {
    const group = getGroupForUser(userId, nextRoom.id);
    if (group) {
      syncSocketRoomState(socket, nextRoom, group.isOwner);
    }
    return;
  }

  leaveCall(io, socket);
  if (currentRoom) {
    socket.leave(chatChannel(currentRoom.id));
    socket
      .to(chatChannel(currentRoom.id))
      .emit(
        "chat:message",
        createSystemMessage(
          `${user} left ${currentRoom.name}.`,
          `${socket.id}-left-room`,
        ),
      );
  }

  socket.join(chatChannel(nextRoom.id));
  socket.data.roomId = nextRoom.id;

  const nextGroup = getGroupForUser(userId, nextRoom.id);
  if (nextGroup) {
    syncSocketRoomState(socket, nextRoom, nextGroup.isOwner);
  }

  socket
    .to(chatChannel(nextRoom.id))
    .emit(
      "chat:message",
      createSystemMessage(
        `${user} joined ${nextRoom.name}.`,
        `${socket.id}-joined-room`,
      ),
    );
};

app.prepare().then(() => {
  const httpServer = createServer((req, res) => handle(req, res));

  const io: ChatServer = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  io.use((socket, nextSocket) => {
    const origin = socket.handshake.headers.origin;
    const host = socket.handshake.headers.host;

    if (origin) {
      try {
        if (new URL(origin).host !== host) {
          nextSocket(new Error("Origin not allowed."));
          return;
        }
      } catch {
        nextSocket(new Error("Origin not allowed."));
        return;
      }
    }

    const userId = getSessionUserId(socket.handshake.headers.cookie);
    const user = userId ? getUserById(userId) : undefined;
    if (!getAuthConfig() || !user) {
      nextSocket(new Error("Authentication required."));
      return;
    }

    socket.data.userId = user.id;
    socket.data.user = user.username;
    nextSocket();
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId;
    const user = userId ? getUserById(userId) : undefined;
    const availableRooms = userId ? listRooms(userId) : [];

    if (!userId || !user) {
      socket.disconnect(true);
      return;
    }

    socket.data.user = user.username;
    socket.join(userChannel(userId));

    socket.emit("chat:identity", user.username);
    socket.emit("chat:rooms", availableRooms);

    const defaultRoom = availableRooms[0];
    if (defaultRoom) {
      const defaultGroup = getGroupForUser(userId, defaultRoom.id);
      if (defaultGroup) {
        const room = ensureRoom(defaultGroup);
        socket.join(chatChannel(room.id));
        socket.data.roomId = room.id;
        syncSocketRoomState(
          socket,
          room,
          defaultGroup.isOwner,
        );
      }
    }

    socket.on("chat:join", (user) => {
      const currentUser = socket.data.user || "Guest";
      const nextUser =
        typeof user === "string" ? user.trim().toLowerCase().slice(0, 24) : "";

      if (!/^[a-z0-9_]{3,24}$/.test(nextUser)) {
        socket.emit(
          "chat:error",
          "Username must be 3–24 letters, numbers, or underscores.",
        );
        socket.emit("chat:identity", currentUser);
        return;
      }

      let updateResult: ReturnType<typeof updateUserUsername>;
      try {
        updateResult = updateUserUsername(userId, nextUser);
      } catch (error) {
        console.error("Failed to update chat username.", error);
        socket.emit("chat:error", "Unable to update your username.");
        socket.emit("chat:identity", currentUser);
        return;
      }

      if (!updateResult.ok) {
        socket.emit("chat:error", "That username is already taken.");
        socket.emit("chat:identity", currentUser);
        return;
      }

      socket.data.user = updateResult.user.username;
      socket.emit("chat:identity", updateResult.user.username);

      const callParticipant = socket.data.callRoomId
        ? calls.get(socket.data.callRoomId)?.get(socket.id)
        : undefined;

      if (callParticipant && socket.data.callRoomId) {
        callParticipant.user = updateResult.user.username;
        io.to(callChannel(socket.data.callRoomId)).emit(
          "call:peer-media",
          callParticipant,
        );
      }

      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : undefined;

      if (!room) {
        return;
      }

      socket
        .to(chatChannel(room.id))
        .emit(
          "chat:message",
          createSystemMessage(
            `${updateResult.user.username} joined ${room.name}.`,
            `${socket.id}-joined`,
          ),
        );
    });

    socket.on("chat:create-room", (roomName) => {
      const ownerId = socket.data.userId;
      const name = typeof roomName === "string" ? roomName.trim().slice(0, 40) : "";

      if (!ownerId || !name) {
        socket.emit("chat:error", "Please enter a valid group name.");
        return;
      }

      let group: ChatGroup;
      try {
        group = createGroup(ownerId, name);
      } catch (error) {
        console.error("Failed to create chat group.", error);
        socket.emit("chat:error", "Unable to create the group.");
        return;
      }

      const room = ensureRoom(group);
      io.to(userChannel(ownerId)).emit("chat:rooms", listRooms(ownerId));
      moveSocketToRoom(io, socket, room);
    });

    socket.on("chat:add-member", (payload) => {
      const ownerId = socket.data.userId;
      const groupId =
        typeof payload?.roomId === "string" ? payload.roomId.trim() : "";
      const username =
        typeof payload?.username === "string"
          ? payload.username.trim().toLowerCase()
          : "";

      if (!ownerId || !groupId || !/^[a-z0-9_]{3,24}$/.test(username)) {
        socket.emit("chat:error", "Enter a valid username.");
        return;
      }

      let result: ReturnType<typeof addGroupMember>;
      try {
        result = addGroupMember(ownerId, groupId, username);
      } catch (error) {
        console.error("Failed to add a chat group member.", error);
        socket.emit("chat:error", "Unable to add that member.");
        return;
      }

      if (!result.ok) {
        const messages = {
          "group-not-found": "That group no longer exists.",
          "not-owner": "Only the group owner can add members.",
          "user-not-found": "No account exists with that username.",
          "already-member": "That user is already a group member.",
        };
        socket.emit("chat:error", messages[result.reason]);
        return;
      }

      io.to(userChannel(result.member.id)).emit(
        "chat:rooms",
        listRooms(result.member.id),
      );
      socket.emit(
        "chat:notice",
        `Added ${result.member.username} to ${result.group.name}.`,
      );
    });

    socket.on("chat:leave-group", (groupId) => {
      const leavingUserId = socket.data.userId;
      const leavingGroupId =
        typeof groupId === "string" ? groupId.trim() : "";

      if (!leavingUserId || !leavingGroupId) {
        socket.emit("chat:error", "Unable to leave that group.");
        return;
      }

      let result: ReturnType<typeof leaveGroup>;
      try {
        result = leaveGroup(leavingUserId, leavingGroupId);
      } catch (error) {
        console.error("Failed to leave chat group.", error);
        socket.emit("chat:error", "Unable to leave that group.");
        return;
      }

      if (!result.ok) {
        const messages = {
          "group-not-found": "That group no longer exists.",
          "not-member": "You are not a member of that group.",
          "owner-has-members":
            "Group owners can leave only after everyone else has left.",
        };
        socket.emit("chat:error", messages[result.reason]);
        return;
      }

      const availableRooms = listRooms(leavingUserId);
      io.to(userChannel(leavingUserId)).emit("chat:rooms", availableRooms);
      io.to(userChannel(leavingUserId)).emit(
        "chat:group-left",
        leavingGroupId,
      );

      const affectedSockets = Array.from(io.sockets.sockets.values()).filter(
        (connectedSocket) =>
          connectedSocket.data.userId === leavingUserId &&
          connectedSocket.data.roomId === leavingGroupId,
      );

      if (!result.deleted && affectedSockets.length > 0) {
        io.to(chatChannel(leavingGroupId))
          .except(userChannel(leavingUserId))
          .emit(
            "chat:message",
            createSystemMessage(
              `${socket.data.user || "A member"} left ${result.group.name}.`,
              `${socket.id}-left-group`,
            ),
          );
      }

      for (const affectedSocket of affectedSockets) {
        leaveCall(io, affectedSocket);
        affectedSocket.leave(chatChannel(leavingGroupId));
        affectedSocket.data.roomId = undefined;
        affectedSocket.emit("chat:room", null);
        affectedSocket.emit("chat:history", []);
      }

      if (result.deleted) {
        calls.delete(leavingGroupId);
        rooms.delete(leavingGroupId);
      }

      socket.emit(
        "chat:notice",
        result.deleted
          ? `You left and deleted ${result.group.name}.`
          : `You left ${result.group.name}.`,
      );
    });

    socket.on("chat:switch-room", (roomId) => {
      const userId = socket.data.userId;
      const nextRoomId = typeof roomId === "string" ? roomId.trim() : "";
      const group =
        userId && nextRoomId ? getGroupForUser(userId, nextRoomId) : undefined;

      if (!group) {
        socket.emit("chat:error", "You are not a member of that group.");
        return;
      }

      moveSocketToRoom(io, socket, ensureRoom(group));
    });

    socket.on("chat:message", (payload) => {
      const text = typeof payload?.text === "string" ? payload.text.trim() : "";
      const userId = socket.data.userId;
      const roomId = socket.data.roomId;

      if (!text) {
        return;
      }

      if (!userId || !roomId || !getGroupForUser(userId, roomId)) {
        socket.emit("chat:error", "You are not a member of that group.");
        return;
      }

      const room = rooms.get(roomId);

      if (!room) {
        return;
      }

      const message = {
        id: `${Date.now()}-${socket.id}`,
        user: socket.data.user || "User",
        text,
        timestamp: new Date().toISOString(),
      };

      addRoomMessage(room, message);

      io.to(chatChannel(room.id)).emit("chat:message", message);
    });

    socket.on("call:join", (media) => {
      const userId = socket.data.userId;
      const roomId = socket.data.roomId;
      const room =
        userId && roomId && getGroupForUser(userId, roomId)
          ? rooms.get(roomId)
          : undefined;

      if (!room) {
        socket.emit("call:error", "You are not a member of that group.");
        return;
      }

      if (socket.data.callRoomId === room.id) {
        return;
      }

      leaveCall(io, socket);

      const participants =
        calls.get(room.id) ?? new Map<string, CallParticipant>();

      if (participants.size >= MAX_CALL_PARTICIPANTS) {
        socket.emit(
          "call:error",
          `This call is full (max ${MAX_CALL_PARTICIPANTS} people).`,
        );
        return;
      }

      const isFirstParticipant = participants.size === 0;
      const participant: CallParticipant = {
        id: socket.id,
        user: socket.data.user || "Guest",
        audio: Boolean(media?.audio),
        video: Boolean(media?.video),
      };

      socket.emit("call:participants", Array.from(participants.values()));

      participants.set(socket.id, participant);
      calls.set(room.id, participants);
      socket.data.callRoomId = room.id;

      socket.to(callChannel(room.id)).emit("call:peer-joined", participant);
      socket.join(callChannel(room.id));

      io.to(chatChannel(room.id)).emit("call:state", {
        roomId: room.id,
        count: participants.size,
      });

      if (isFirstParticipant) {
        socket.to(chatChannel(room.id)).emit("call:ring", {
          roomId: room.id,
          roomName: room.name,
          user: participant.user,
        });
      }
    });

    socket.on("call:signal", (payload) => {
      const callRoomId = socket.data.callRoomId;
      const target = typeof payload?.to === "string" ? payload.to : "";

      // Only relay between sockets that share the same call.
      if (!callRoomId || !calls.get(callRoomId)?.has(target)) {
        return;
      }

      io.to(target).emit("call:signal", {
        from: socket.id,
        data: payload.data,
      });
    });

    socket.on("call:media-state", (media) => {
      const callRoomId = socket.data.callRoomId;
      const participant = callRoomId
        ? calls.get(callRoomId)?.get(socket.id)
        : undefined;

      if (!callRoomId || !participant) {
        return;
      }

      participant.audio = Boolean(media?.audio);
      participant.video = Boolean(media?.video);

      socket.to(callChannel(callRoomId)).emit("call:peer-media", participant);
    });

    socket.on("call:leave", () => {
      leaveCall(io, socket);
    });

    socket.on("disconnect", () => {
      leaveCall(io, socket);

      const user = socket.data.user || "Guest";
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : undefined;

      if (!room) {
        return;
      }

      socket
        .to(chatChannel(room.id))
        .emit(
          "chat:message",
          createSystemMessage(
            `${user} left ${room.name}.`,
            `${socket.id}-left`,
          ),
        );
    });
  });

  httpServer
    .once("error", (error) => {
      console.error(error);
      process.exit(1);
    })
    .listen(port, hostname, () => {
      console.log(`> NextChat ready on http://${hostname}:${port}`);
    });
});
