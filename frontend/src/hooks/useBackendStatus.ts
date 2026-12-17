import { useEffect, useState } from "react";

type HealthResponse = {
  status: string;
  database: string;
};

export type DevUser = {
  id: string;
  username: string;
};

type BackendStatus = {
  health: HealthResponse | null;
  users: DevUser[];
  error: string | null;
};

export function useBackendStatus(): BackendStatus {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  //const [users, setUsers] = useState<DevUser[]>([]);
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
        setHealth(healthBody);
        setError(null);

        /* const usersResponse = await fetch("/api/dev/users", {
          signal: controller.signal,
        });
        if (!usersResponse.ok) {
          throw new Error(`Could not load seeded users (${usersResponse.status})`);
        }
        const usersBody = (await usersResponse.json()) as DevUser[];
		
        setUsers({});*/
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

  return { health, users: [], error };
}
