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
      className="fixed inset-0 z-100 flex items-center justify-center bg-black/60 p-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="users-popup-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800 shadow-2xl shadow-black/50"
      >
        <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-3">
          <h2 id="users-popup-title" className="text-sm font-semibold tracking-tight">
            Users ({users.length})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded px-1.5 text-lg leading-none text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-cyan-600"
          >
            ×
          </button>
        </div>
        {users.length === 0 ? (
          <p className="px-4 py-6 text-sm text-zinc-400">No users seeded.</p>
        ) : (
          <ul className="flex-1 divide-y divide-zinc-700 overflow-y-auto text-sm">
            {users.map((user) => (
              <li
                key={user.id}
                className="flex items-baseline justify-between gap-4 px-4 py-2"
              >
                <span className="font-medium">{user.username}</span>
                <span className="truncate font-mono text-xs text-zinc-500">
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
