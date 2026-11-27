
import { useState, type RefObject } from "react";
import type { DevUser } from "../hooks/useBackendStatus";
import { DatabaseChecker } from "./DatabaseChecker";
import { UsersPopup } from "./UsersPopup";

type HeaderProps = {
  database: string | null;
  users: DevUser[];
  error: string | null;
  fpsRef: RefObject<HTMLSpanElement | null>;
};

export function Header({ database, users, error, fpsRef }: HeaderProps) {
  const [isUsersOpen, setIsUsersOpen] = useState(false);
  const userCount = users.length;

  return (
    <header className="flex items-center justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-800/60 px-4 py-3">
      <div className="flex items-baseline gap-2">
        <span className="text-lg font-semibold tracking-tight">pointblank</span>
        <span className="text-xs uppercase tracking-widest text-zinc-500">dev</span>
        <span className="tabular-nums text-blue-400 bg-zinc-700 p-1 m-0 rounded-4xl"><a href="/">Home</a></span>
      </div>
      <div className="flex items-center gap-4 text-xs">
        <span ref={fpsRef} className="tabular-nums text-zinc-400">fps: --</span>
        <DatabaseChecker database={database} error={error} />
        <button onClick={() => setIsUsersOpen(true)} className="tabular-nums text-zinc-400">
          {userCount} {userCount === 1 ? "user" : "users"}
        </button>
        {error !== null && (
          <span className="max-w-xs truncate text-rose-400" title={error}>
            {error}
          </span>
        )}
      </div>
      {isUsersOpen && (
        <UsersPopup users={users} onClose={() => setIsUsersOpen(false)} />
      )}
    </header>
  );
}


