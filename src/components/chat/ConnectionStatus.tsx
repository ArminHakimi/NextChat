"use client";

interface ConnectionStatusProps {
  isConnected: boolean;
}

export default function ConnectionStatus({
  isConnected,
}: ConnectionStatusProps) {
  return (
    <div
      className={`nav-connection-status${isConnected ? " connected" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="connection-status-indicator" aria-hidden="true" />
      <span className="nav-connection-label">
        {isConnected ? "Live now" : "Reconnecting"}
      </span>
    </div>
  );
}
