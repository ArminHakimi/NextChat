import { NextRequest, NextResponse } from "next/server";
import { getAuthConfig, hasValidSession } from "@/lib/auth";

const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/logout",
]);

export function proxy(request: NextRequest) {
  if (PUBLIC_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  const authConfig = getAuthConfig();
  if (authConfig && hasValidSession(request.headers.get("cookie"))) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  if (request.nextUrl.pathname.startsWith("/api/")) {
    const status = authConfig ? 401 : 503;
    const message = authConfig
      ? "Authentication required."
      : "Set APP_AUTH_SECRET (at least 32 characters) to enable accounts.";

    return NextResponse.json(
      { error: message },
      {
        status,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|_next/webpack-hmr|favicon.ico|pwa-icons/|sw.js|manifest.webmanifest).*)",
  ],
};
