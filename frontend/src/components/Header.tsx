import { useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import type { DevUser } from "../hooks/useBackendStatus";
import { DatabaseChecker } from "./DatabaseChecker";
import { UsersPopup } from "./UsersPopup";
import { Logo } from "./ui/Logo";
import { ThemeToggle } from "./ui/ThemeToggle";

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
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface px-4 py-2.5">
      <div className="flex items-center gap-3">
        <Link to="/" aria-label="pointblank home" className="text-ink">
          <Logo />
        </Link>
        <span className="text-xs text-faint">dev</span>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <span ref={fpsRef} className="font-mono tabular-nums text-faint">fps: --</span>
        <DatabaseChecker database={database} error={error} />
        <ThemeToggle />
        <button
          onClick={() => setIsUsersOpen(true)}
          className="rounded-control border border-line px-2 py-1 tabular-nums transition-colors hover:border-line-strong hover:text-ink"
        >
          {userCount} {userCount === 1 ? "user" : "users"}
        </button>
        <Link
          to="/lobby"
          className="transition-colors hover:text-ink"
        >
          Exit demo
        </Link>
        {error !== null && (
          <span className="max-w-xs truncate text-live-soft" title={error}>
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
