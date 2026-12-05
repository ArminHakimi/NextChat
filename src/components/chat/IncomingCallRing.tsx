"use client";

import type { IncomingRing } from "@/lib/useRoomCall";

interface IncomingCallRingProps {
  ring: IncomingRing;
  onJoin: () => void;
  onDismiss: () => void;
}

export default function IncomingCallRing({
  ring,
  onJoin,
  onDismiss,
}: IncomingCallRingProps) {
  return (
    <div className="call-ring" role="alert">
      <span>
        <strong>{ring.user}</strong> started a call in {ring.roomName}.
      </span>
      <div className="call-ring-actions">
        <button className="button" type="button" onClick={onJoin}>
          Join
        </button>
        <button className="call-control" type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
