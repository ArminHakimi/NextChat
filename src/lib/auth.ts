import { randomBytes, scryptSync, createHmac, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE_NAME = "nextchat_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;

interface AuthConfig {
  secret: string;
}

export function isAuthRequired(): boolean {
  return true;
}

export function getAuthConfig(): AuthConfig | null {
  const secret = process.env.APP_AUTH_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    return null;
  }

  return { secret };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString("hex")}.${hash.toString("hex")}`;
}

export function verifyPassword(password: string, passwordHash: string): boolean {
  const [saltValue, hashValue, extra] = passwordHash.split(".");

  if (
    extra !== undefined ||
    !/^[a-f0-9]{32}$/.test(saltValue ?? "") ||
    !/^[a-f0-9]{128}$/.test(hashValue ?? "")
  ) {
    return false;
  }

  const expected = Buffer.from(hashValue, "hex");
  const provided = scryptSync(password, Buffer.from(saltValue, "hex"), 64);
  return timingSafeEqual(provided, expected);
}

export function createSessionToken(
  userId: number,
  config: AuthConfig,
): string {
  const issuedAt = Date.now();
  const nonce = randomBytes(16).toString("hex");
  const payload = `${issuedAt}.${userId}.${nonce}`;
  const signature = createHmac("sha256", config.secret)
    .update(`nextchat-session-v1:${payload}`)
    .digest("hex");

  return `${payload}.${signature}`;
}

function getUserIdFromToken(
  token: string,
  config: AuthConfig,
): number | null {
  const [issuedAtValue, userIdValue, nonce, signature, extra] =
    token.split(".");
  const issuedAt = Number(issuedAtValue);
  const userId = Number(userIdValue);

  if (
    extra !== undefined ||
    !Number.isSafeInteger(issuedAt) ||
    !Number.isSafeInteger(userId) ||
    userId < 1 ||
    !/^[a-f0-9]{32}$/.test(nonce ?? "") ||
    !/^[a-f0-9]{64}$/.test(signature ?? "") ||
    issuedAt > Date.now() ||
    Date.now() - issuedAt > SESSION_MAX_AGE_MS
  ) {
    return null;
  }

  const payload = `${issuedAtValue}.${userIdValue}.${nonce}`;
  const expected = createHmac("sha256", config.secret)
    .update(`nextchat-session-v1:${payload}`)
    .digest();

  if (!timingSafeEqual(Buffer.from(signature, "hex"), expected)) {
    return null;
  }

  return userId;
}

export function getSessionUserId(
  cookieHeader: string | null | undefined,
): number | null {
  const config = getAuthConfig();
  if (!config || !cookieHeader) {
    return null;
  }

  const cookiePrefix = `${AUTH_COOKIE_NAME}=`;
  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookiePrefix));

  return cookie
    ? getUserIdFromToken(cookie.slice(cookiePrefix.length), config)
    : null;
}

export function hasValidSession(
  cookieHeader: string | null | undefined,
): boolean {
  return getSessionUserId(cookieHeader) !== null;
}

export async function hasValidCookie(): Promise<boolean> {
  const config = getAuthConfig();
  const { cookies } = await import("next/headers");
  const currentCookies = await cookies();
  if (!config || !currentCookies.has(AUTH_COOKIE_NAME)) {
    return false;
  }

  const token = currentCookies.get(AUTH_COOKIE_NAME)?.value ?? "";
  return getUserIdFromToken(token, config) !== null;
}
