import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";

export interface ChatGroup {
  id: string;
  name: string;
  ownerId: number;
}

export interface ChatGroupSummary extends ChatGroup {
  isOwner: boolean;
}

export interface ChatUser {
  id: number;
  username: string;
  passwordHash: string;
}

type GroupMemberResult =
  | { ok: true; group: ChatGroup; member: Pick<ChatUser, "id" | "username"> }
  | {
      ok: false;
      reason: "group-not-found" | "not-owner" | "user-not-found" | "already-member";
    };

type LeaveGroupResult =
  | { ok: true; group: ChatGroup; deleted: boolean }
  | {
      ok: false;
      reason: "group-not-found" | "not-member" | "owner-has-members";
    };

let database: Database.Database | undefined;
let lobbyRoomsRemoved = false;

function getDatabase(): Database.Database {
  if (database) {
    return database;
  }

  const configuredPath = process.env.DATABASE_PATH ?? "data/nextchat.sqlite";
  const databasePath =
    configuredPath === ":memory:"
      ? configuredPath
      : isAbsolute(configuredPath)
        ? configuredPath
        : join(
            process.cwd(),
            "data",
            configuredPath.replace(/^data[\\/]/, ""),
          );

  if (databasePath !== ":memory:") {
    mkdirSync(dirname(databasePath), { recursive: true });
  }

  database = new Database(databasePath);
  database.pragma("foreign_keys = ON");
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS chat_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (group_id, user_id)
    );
  `);

  if (!lobbyRoomsRemoved) {
    database
      .prepare("DELETE FROM chat_groups WHERE name = 'Lobby'")
      .run();
    lobbyRoomsRemoved = true;
  }

  return database;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE"
  );
}

export function createUser(
  username: string,
  passwordHash: string,
): ChatUser | null {
  const db = getDatabase();

  try {
    return db.transaction(() => {
      const result = db
        .prepare(
          "INSERT INTO users (username, password_hash) VALUES (?, ?)",
        )
        .run(username, passwordHash);
      const userId = Number(result.lastInsertRowid);

      return { id: userId, username, passwordHash };
    })();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return null;
    }

    throw error;
  }
}

export function getUserByUsername(username: string): ChatUser | undefined {
  return getDatabase()
    .prepare(
      "SELECT id, username, password_hash AS passwordHash FROM users WHERE username = ?",
    )
    .get(username) as ChatUser | undefined;
}

export function getUserById(userId: number): ChatUser | undefined {
  return getDatabase()
    .prepare(
      "SELECT id, username, password_hash AS passwordHash FROM users WHERE id = ?",
    )
    .get(userId) as ChatUser | undefined;
}

export function updateUserUsername(
  userId: number,
  username: string,
): { ok: true; user: ChatUser } | { ok: false; reason: "taken" } {
  const db = getDatabase();

  try {
    db.prepare("UPDATE users SET username = ? WHERE id = ?").run(
      username,
      userId,
    );
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { ok: false, reason: "taken" };
    }

    throw error;
  }

  const user = getUserById(userId);
  if (!user) {
    throw new Error("Updated user not found.");
  }

  return { ok: true, user };
}

export function createGroup(ownerId: number, name: string): ChatGroup {
  const id = randomUUID();
  const db = getDatabase();

  db.transaction(() => {
    db.prepare(
      "INSERT INTO chat_groups (id, name, owner_id) VALUES (?, ?, ?)",
    ).run(id, name, ownerId);
    db.prepare(
      "INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, 'owner')",
    ).run(id, ownerId);
  })();

  return { id, name, ownerId };
}

export function getUserGroups(userId: number): ChatGroupSummary[] {
  const rows = getDatabase()
    .prepare(
      `SELECT g.id, g.name, g.owner_id AS ownerId, (g.owner_id = ?) AS isOwner
       FROM chat_groups g
       INNER JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ?
       ORDER BY g.created_at, g.name`,
    )
    .all(userId, userId) as Array<
    Omit<ChatGroupSummary, "isOwner"> & { isOwner: number }
  >;

  return rows.map((group) => ({ ...group, isOwner: Boolean(group.isOwner) }));
}

export function getGroupForUser(
  userId: number,
  groupId: string,
): ChatGroupSummary | undefined {
  const group = getDatabase()
    .prepare(
      `SELECT g.id, g.name, g.owner_id AS ownerId, (g.owner_id = ?) AS isOwner
       FROM chat_groups g
       INNER JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? AND g.id = ?`,
    )
    .get(userId, userId, groupId) as
    | (Omit<ChatGroupSummary, "isOwner"> & { isOwner: number })
    | undefined;

  return group ? { ...group, isOwner: Boolean(group.isOwner) } : undefined;
}

export function addGroupMember(
  ownerId: number,
  groupId: string,
  username: string,
): GroupMemberResult {
  const db = getDatabase();
  const group = db
    .prepare(
      "SELECT id, name, owner_id AS ownerId FROM chat_groups WHERE id = ?",
    )
    .get(groupId) as ChatGroup | undefined;

  if (!group) {
    return { ok: false, reason: "group-not-found" };
  }

  if (group.ownerId !== ownerId) {
    return { ok: false, reason: "not-owner" };
  }

  const member = db
    .prepare("SELECT id, username FROM users WHERE username = ?")
    .get(username) as Pick<ChatUser, "id" | "username"> | undefined;

  if (!member) {
    return { ok: false, reason: "user-not-found" };
  }

  const result = db
    .prepare(
      "INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, 'member')",
    )
    .run(groupId, member.id);

  if (result.changes === 0) {
    return { ok: false, reason: "already-member" };
  }

  return { ok: true, group, member };
}

export function leaveGroup(
  userId: number,
  groupId: string,
): LeaveGroupResult {
  const db = getDatabase();
  const leaveGroupTransaction = db.transaction((): LeaveGroupResult => {
    const group = db
      .prepare(
        "SELECT id, name, owner_id AS ownerId FROM chat_groups WHERE id = ?",
      )
      .get(groupId) as ChatGroup | undefined;

    if (!group) {
      return { ok: false, reason: "group-not-found" };
    }

    if (group.ownerId === userId) {
      const otherMember = db
        .prepare(
          "SELECT 1 FROM group_members WHERE group_id = ? AND user_id != ? LIMIT 1",
        )
        .get(groupId, userId);

      if (otherMember) {
        return { ok: false, reason: "owner-has-members" };
      }

      db.prepare("DELETE FROM chat_groups WHERE id = ?").run(groupId);
      return { ok: true, group, deleted: true };
    }

    const result = db
      .prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?")
      .run(groupId, userId);

    if (result.changes === 0) {
      return { ok: false, reason: "not-member" };
    }

    return { ok: true, group, deleted: false };
  });

  return leaveGroupTransaction.immediate();
}
