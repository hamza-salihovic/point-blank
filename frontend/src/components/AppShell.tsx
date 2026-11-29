import { Link, NavLink, Outlet } from "react-router-dom";

const navLinkClass = "rounded-2xl px-2 py-0.5 bg-zinc-300";

export function AppShell()
{
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="flex items-center gap-5 p-2.5">
        <Link to="/" className="text-lg font-semibold tracking-tight">pointblank</Link>
        <nav>
          <ul className="m-0 flex gap-5 p-0">
            <li><NavLink to="/lobby" className={navLinkClass}>Lobby</NavLink></li>
            <li><NavLink to="/play/fromappshell"className={navLinkClass}>Play</NavLink></li>
            <li><NavLink to="/gameRoom" className={navLinkClass}>Demo room</NavLink></li>
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-5">
          <Link to="/login" className="rounded-2xl px-2 py-0.5 bg-zinc-300">Login</Link>
        </div>
      </header>

      <main className="flex-1 overflow-hidden m-1 border-2">
        <Outlet />
      </main>

      <footer className="flex justify-end gap-5 p-2.5 z-10">
        <Link to="/privacy" className="rounded-2xl px-2 py-0.5 bg-cyan-300">Privacy</Link>
        <Link to="/terms" className="rounded-2xl px-2 py-0.5 bg-cyan-300">Terms</Link>
      </footer>
    </div>
  );
}
