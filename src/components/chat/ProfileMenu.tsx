"use client";

import type { FormEvent, RefObject } from "react";

interface ProfileMenuProps {
  displayName: string;
  draftName: string;
  menuRef: RefObject<HTMLDetailsElement | null>;
  onDraftNameChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export default function ProfileMenu({
  displayName,
  draftName,
  menuRef,
  onDraftNameChange,
  onSubmit,
}: ProfileMenuProps) {
  return (
    <details className="profile-menu" ref={menuRef}>
      <summary className="profile-menu-trigger">
        <span className="profile-avatar" aria-hidden="true">
          {displayName.charAt(0).toUpperCase()}
        </span>
        <span>{displayName}</span>
      </summary>
      <div className="profile-menu-panel">
        <h2>Profile</h2>
        <form className="stack-form" onSubmit={onSubmit}>
          <label htmlFor="display-name">User name</label>
          <input
            id="display-name"
            value={draftName}
            onChange={(event) => onDraftNameChange(event.target.value)}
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
    </details>
  );
}
