import { chmod, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvatarStorage } from "./avatar-storage";

let dir: string;
let bin: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pointblank-avatars-"));
	bin = await mkdtemp(join(tmpdir(), "pointblank-bin-"));
});

afterEach(async () => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	await rm(dir, { recursive: true, force: true });
	await rm(bin, { recursive: true, force: true });
});

describe("AvatarStorage", () => {
	it("rejects an image and logs a warning when the decoder runs out of time", async () => {
		// Stands in for a decoder that hangs, so the test needs no Pillow
		await writeFile(join(bin, "python3"), "#!/bin/sh\nexec sleep 30\n");
		await chmod(join(bin, "python3"), 0o755);
		vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});

		expect(await new AvatarStorage(dir).save(Buffer.alloc(1234))).toBeNull();

		expect(warn).toHaveBeenCalledExactlyOnceWith("Avatar decoder killed after 3 s (1234 byte upload)");
		expect(await readdir(dir)).toEqual([]);
	}, 10_000);
});
