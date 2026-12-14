import { useEffect } from "react";
import type { DevUser } from "../hooks/useBackendStatus";

type UsersPopupProps = {
  users: DevUser[];
  onClose: () => void;
};

export function UsersPopup({ users, onClose }: UsersPopupProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-overlay/80 p-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="users-popup-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-control border border-line bg-surface"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 id="users-popup-title" className="text-sm text-ink">
            Users ({users.length})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="px-1.5 text-lg leading-none text-muted transition-colors hover:text-ink "
          >
            ×
          </button>
        </div>
        {users.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">No users seeded.</p>
        ) : (
          <ul className="flex-1 divide-y divide-line overflow-y-auto text-sm">
            {users.map((user) => (
              <li
                key={user.id}
                className="flex items-baseline justify-between gap-4 px-4 py-2"
              >
                <span className="text-ink">{user.username}</span>
                <span className="truncate font-mono text-xs text-faint">
                  {user.id}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
