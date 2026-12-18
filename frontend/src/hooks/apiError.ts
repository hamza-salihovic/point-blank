type ErrorIssue = {
	message?: unknown;
};

type ErrorBody = {
	message?: unknown;
	issues?: unknown;
};

// ZodBodyPipe answers a 400 as { message: "Validation failed", issues: ZodIssue[] }, so the
// per-field issues say more than the summary. A proxy can answer with HTML, so a body that is
// not JSON falls back to the caller's message.
export async function readApiError(
	response: Response,
	fallback = `Request failed ${response.status}`,
): Promise<string> {
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		return fallback;
	}
	if (typeof body !== "object" || body === null) {
		return fallback;
	}
	const { message, issues } = body as ErrorBody;
	if (Array.isArray(issues)) {
		const messages = issues
			.map((issue) => (issue as ErrorIssue | null)?.message)
			.filter((text): text is string => typeof text === "string" && text.trim().length > 0)
			.map((text) => text.trim());
		if (messages.length > 0) {
			return messages.join(", ");
		}
	}
	if (typeof message === "string" && message.trim().length > 0) {
		return message.trim();
	}
	return fallback;
}
