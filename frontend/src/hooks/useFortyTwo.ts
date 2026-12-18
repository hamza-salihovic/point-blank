import { useEffect, useState } from "react";
import type { FortyTwoStatus } from "@pointblank/shared";

export function useFortyTwo() {
	const [status, setStatus] = useState<FortyTwoStatus | null>(null);
	useEffect(() => {
		const controller = new AbortController();
		fetch("/api/auth/42/status", { signal: controller.signal })
			.then(async response => {
				if (response.ok) setStatus(await response.json());
			})
			.catch(() => {}); // Local authentication still works if 42 is unavailable.
		return () => controller.abort();
	}, []);
	return status;
}
