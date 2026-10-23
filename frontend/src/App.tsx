import { useEffect, useState } from "react";
import { serverEventNames } from "@pointblank/shared";

type HealthResponse = {
  status: string;
  database: string;
};

type DevUser = {
  id: string;
  username: string;
};

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [users, setUsers] = useState<DevUser[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const healthResponse = await fetch("/api/health", {
          signal: controller.signal,
        });
        if (!healthResponse.ok) {
          throw new Error(`Health check failed (${healthResponse.status})`);
        }
        const healthBody = (await healthResponse.json()) as HealthResponse;

        const usersResponse = await fetch("/api/dev/users", {
          signal: controller.signal,
        });
        if (!usersResponse.ok) {
          throw new Error(`Could not load seeded users (${usersResponse.status})`);
        }
        const usersBody = (await usersResponse.json()) as DevUser[];

        setHealth(healthBody);
        setUsers(usersBody);
        setError(null);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") {
          return;
        }
        setError(caught instanceof Error ? caught.message : "Request failed");
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-16 text-zinc-100">
      <div className="mx-auto max-w-2xl">
        <p className="text-sm tracking-[0.2em] text-zinc-500 uppercase">
          Point Blank
        </p>
        <h1 className="mt-2 text-3xl font-semibold">Walking skeleton</h1>
        <p className="mt-3 text-zinc-400">
          HTTPS proxy, API, and database are up when the seeded logins appear
          below.
        </p>

        <section className="mt-8 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
          <h2 className="text-sm font-medium text-zinc-300">Backend</h2>
          {error ? (
            <p className="mt-2 text-red-400">{error}</p>
          ) : health ? (
            <p className="mt-2 text-emerald-400">
              {health.status}, database {health.database}
            </p>
          ) : (
            <p className="mt-2 text-zinc-500">Checking health…</p>
          )}
        </section>

        <section className="mt-4 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
          <h2 className="text-sm font-medium text-zinc-300">Seeded users</h2>
          {users.length === 0 ? (
            <p className="mt-2 text-zinc-500">No users loaded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-800">
              {users.map((user) => (
                <li key={user.id} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="font-medium">{user.username}</span>
                  <code className="text-xs text-zinc-500">{user.id}</code>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mt-6 text-xs text-zinc-600">
          Shared socket events: {serverEventNames.join(", ")}
        </p>
      </div>
    </main>
  );
}
