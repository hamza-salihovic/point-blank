import { type ExecutionContext, ServiceUnavailableException } from "@nestjs/common";
import { EMPTY, NEVER } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { AvatarLimit } from "./avatar-limit";

function request(userId: string) {
	return { switchToHttp: () => ({ getRequest: () => ({ userId }) }) } as unknown as ExecutionContext;
}

describe("AvatarLimit", () => {
	it("bounds pending uploads across accounts and releases cancelled requests", () => {
		const limit = new AvatarLimit();
		const pending = Array.from({ length: 8 }, (_, i) =>
			limit.intercept(request(String(i)), { handle: () => NEVER }).subscribe());
		const next = () => limit.intercept(request("other"), { handle: () => EMPTY }).subscribe();
		expect(next).toThrow(ServiceUnavailableException);
		pending[0].unsubscribe();
		expect(next).not.toThrow();
		for (const sub of pending) sub.unsubscribe();
	});

	it("allows another request after a minute", () => {
		vi.useFakeTimers();
		try {
			const limit = new AvatarLimit();
			const upload = () => limit.intercept(request("alice"), { handle: () => EMPTY }).subscribe();
			for (let i = 0; i < 5; i++) upload();
			expect(upload).toThrow();
			vi.advanceTimersByTime(60_000);
			expect(upload).not.toThrow();
		} finally {
			vi.useRealTimers();
		}
	});
});
