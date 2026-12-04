"use client";

import { useState } from "react";

export default function LogoutButton() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }

    setIsLoggingOut(true);

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Cache-Control": "no-store" },
        credentials: "same-origin",
      });

      if (!response.ok) {
        setIsLoggingOut(false);
        return;
      }

      window.location.replace("/login");
    } catch {
      setIsLoggingOut(false);
    }
  };

  return (
    <button
      className="nav-logout"
      type="button"
      onClick={() => void handleLogout()}
      disabled={isLoggingOut}
    >
      {isLoggingOut ? "Logging out..." : "Log out"}
    </button>
  );
}
