import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  createSessionToken,
  getAuthConfig,
  hashPassword,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth";
import { createUser } from "@/lib/database";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const config = getAuthConfig();
  if (!config) {
    return NextResponse.json(
      {
        error:
          "Account access is not configured. Set APP_AUTH_SECRET to a value of at least 32 characters.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const username =
    typeof payload === "object" &&
    payload !== null &&
    "username" in payload &&
    typeof payload.username === "string"
      ? payload.username.trim().toLowerCase()
      : "";
  const password =
    typeof payload === "object" &&
    payload !== null &&
    "password" in payload &&
    typeof payload.password === "string"
      ? payload.password
      : "";

  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return NextResponse.json(
      { error: "Username must be 3–24 letters, numbers, or underscores." },
      { status: 400 },
    );
  }

  if (password.length < 10 || password.length > 128) {
    return NextResponse.json(
      { error: "Password must be between 10 and 128 characters." },
      { status: 400 },
    );
  }

  const user = createUser(username, hashPassword(password));
  if (!user) {
    return NextResponse.json(
      { error: "That username is already taken." },
      { status: 409 },
    );
  }

  const response = NextResponse.json(
    { success: true, username: user.username },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(AUTH_COOKIE_NAME, createSessionToken(user.id, config), {
    httpOnly: true,
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
