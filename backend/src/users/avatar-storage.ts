import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { AVATAR_MAX_PIXELS } from "@pointblank/shared";

// Injection token for the folder uploaded avatars are stored in
export const AVATAR_DIR = Symbol("AVATAR_DIR");

const FILE_NAME = /^[0-9a-f-]{36}\.(png|jpg|webp)$/;
const DECODE_TIMEOUT_MS = 3000;

function encodeAvatar(content: Buffer, logger: Logger): Promise<Buffer | null> {
	return new Promise((resolve, reject) => {
		const args = ["-I", join(__dirname, "encode-avatar.py"), String(AVATAR_MAX_PIXELS)];
		const child = execFile("python3", args, {
			timeout: DECODE_TIMEOUT_MS, killSignal: "SIGKILL", encoding: "buffer"
		}, (err, output) => {
			if (!err) {
				resolve(output);
			} else if (err.code === 65) {
				resolve(null);
			} else if (err.killed) {
				// A hostile image or a slow machine. The player gets the same 400 for both.
				logger.warn(`Avatar decoder killed after ${DECODE_TIMEOUT_MS / 1000} s (${content.length} byte upload)`);
				resolve(null);
			} else {
				reject(err);
			}
		});
		child.stdin?.on("error", (err: NodeJS.ErrnoException) => {
			if (err.code !== "EPIPE") reject(err);
		});
		child.stdin?.end(content);
	});
}

@Injectable()
export class AvatarStorage {
	private readonly logger = new Logger(AvatarStorage.name);
	// The upload interceptor bounds the number of requests waiting here.
	private decoding: Promise<void> = Promise.resolve();

	constructor(@Inject(AVATAR_DIR) readonly dir: string) {}

	// A new name per upload, so browsers can cache a URL forever and still see a changed avatar.
	async save(content: Buffer): Promise<string | null> {
		const pending = this.decoding.then(() => encodeAvatar(content, this.logger));
		this.decoding = pending.then(() => {}, () => {});
		const image = await pending;
		if (image === null) {
			return null;
		}
		const file = `${randomUUID()}.webp`;
		await mkdir(this.dir, { recursive: true });
		try {
			await writeFile(join(this.dir, file), image);
		} catch (err) {
			await this.remove(file);
			throw err;
		}
		return file;
	}

	async remove(file: string): Promise<void> {
		if (this.isFileName(file)) {
			await rm(join(this.dir, file), { force: true });
		}
	}

	isFileName(file: string): boolean {
		return FILE_NAME.test(file);
	}
}
