import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { execFileSync } from "node:child_process";
import { avatarUrlSchema } from "@pointblank/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AVATAR_DIR } from "../src/users/avatar-storage";
import { createTestApp, resetDatabase } from "./app";
import { type Player, profileHarness } from "./profile-helpers";

let app: INestApplication;
let dir: string;
let images: Record<"png" | "jpeg" | "webp", Buffer>;
const TWO_MIB = 2 * 1024 * 1024;

const { http, signUp } = profileHarness(() => app);

function upload(player: Player, content: Buffer, options = { filename: "me.png", contentType: "image/png" }) {
	return http().post("/api/users/me/avatar").set("Cookie", player.cookie).attach("avatar", content, options);
}

function get(player: Player, url: string) {
	return http().get(url).set("Cookie", player.cookie);
}

async function avatarUrlOf(player: Player): Promise<string | null> {
	const res = await get(player, `/api/users/${player.id}`).expect(200);
	return res.body.avatarUrl;
}

// Prints Python expressions about the image `im`
function inspect(image: Buffer, expressions: string): string {
	const script = `import io,sys; from PIL import Image; im=Image.open(io.BytesIO(sys.stdin.buffer.read())); print(${expressions})`;
	return execFileSync("python3", ["-c", script], { input: image }).toString().trim();
}

beforeAll(async () => {
	const fixtures = join(__dirname, "fixtures");
	images = {
		png: await readFile(join(fixtures, "avatar.png")),
		jpeg: await readFile(join(fixtures, "avatar.jpeg")),
		webp: await readFile(join(fixtures, "avatar.webp")),
	};
	dir = await mkdtemp(join(tmpdir(), "pointblank-avatars-"));
	app = await createTestApp((builder) => builder.overrideProvider(AVATAR_DIR).useValue(dir));
});

afterAll(async () => {
	await app.close();
	await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
	await resetDatabase(app);
	for (const file of await readdir(dir)) {
		await rm(join(dir, file));
	}
});

describe("POST /api/users/me/avatar", () => {
	it("needs a session and stores nothing without one", async () => {
		await http().post("/api/users/me/avatar").attach("avatar", images.png, "me.png").expect(401);

		expect(await readdir(dir)).toEqual([]);
	});

	it.each(["png", "jpeg", "webp"] as const)("stores a %s that other players can load", async (format) => {
		const content = images[format];
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		const res = await upload(alice, content).expect(201);

		expect(res.body).toEqual({ id: alice.id, username: "alice", avatarUrl: expect.stringMatching(/^\/api\//) });
		expect(await avatarUrlOf(alice)).toBe(res.body.avatarUrl);
		const image = await get(bob, res.body.avatarUrl).expect(200);
		expect(image.headers["content-type"]).toBe("image/webp");
		expect(avatarUrlSchema.parse(res.body.avatarUrl)).toBe(res.body.avatarUrl);
		expect(image.body.subarray(8, 12).toString()).toBe("WEBP");
	});

	it("goes by the content, not by the name and type the client claims", async () => {
		const alice = await signUp("alice");

		const res = await upload(alice, images.jpeg, { filename: "../../evil.svg", contentType: "image/svg+xml" }).expect(201);

		const image = await get(alice, res.body.avatarUrl).expect(200);
		expect(image.headers["content-type"]).toBe("image/webp");
	});

	it.each([
		["HTML named .png", Buffer.from("<script>alert(1)</script>")],
		["an SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
		["a GIF", Buffer.from("GIF89a" + "x".repeat(64))],
		["a RIFF file that isn't WEBP", Buffer.from("RIFF\x48\0\0\0WAVEfmt " + "x".repeat(64))],
		["an empty file", Buffer.alloc(0)],
	])("answers 400 for %s and keeps the current avatar", async (_label, content) => {
		const alice = await signUp("alice");
		const { avatarUrl } = (await upload(alice, images.png).expect(201)).body;

		await upload(alice, content).expect(400);

		expect(await avatarUrlOf(alice)).toBe(avatarUrl);
		await get(alice, avatarUrl).expect(200);
	});

	it("rejects a signature alone and damaged image data without replacing the avatar", async () => {
		const alice = await signUp("alice");
		const { avatarUrl } = (await upload(alice, images.png).expect(201)).body;

		for (const broken of [
			images.png.subarray(0, 8),
			images.png.subarray(0, -30),
			images.jpeg.subarray(0, -10),
			images.webp.subarray(0, -10),
		]) {
			await upload(alice, broken).expect(400);
		}

		expect(await avatarUrlOf(alice)).toBe(avatarUrl);
		await get(alice, avatarUrl).expect(200);
		expect(await readdir(dir)).toHaveLength(1);
	});

	it.each(["tiny.png", "animated.webp"])("rejects %s", async (file) => {
		const alice = await signUp("alice");
		await upload(alice, await readFile(join(__dirname, "fixtures", file))).expect(400);
		expect(await readdir(dir)).toEqual([]);
	});

	it("rejects a highly compressed image over 16 megapixels", async () => {
		const alice = await signUp("alice");
		const large = await readFile(join(__dirname, "fixtures/large.png"));
		expect(large.length).toBeLessThan(TWO_MIB);

		await upload(alice, large).expect(400);
		expect(await readdir(dir)).toEqual([]);
	});

	it("limits the scans of a progressive JPEG, each of which decodes the whole image again", async () => {
		const alice = await signUp("alice");
		const source = await readFile(join(__dirname, "fixtures/progressive.jpg"));
		const scans = source.toString("latin1").split("\xff\xda").length - 1;
		const lastScan = source.subarray(source.lastIndexOf("ffda", undefined, "hex"), -2);
		const withScans = (count: number) => Buffer.concat([
			source.subarray(0, -2), ...Array<Buffer>(count - scans).fill(lastScan), source.subarray(-2)
		]);

		const { avatarUrl } = (await upload(alice, withScans(50)).expect(201)).body;
		await upload(alice, withScans(51)).expect(400);

		expect(await avatarUrlOf(alice)).toBe(avatarUrl);
	});

	it("resizes a padded JPEG and strips metadata", async () => {
		const alice = await signUp("alice");
		const source = await readFile(join(__dirname, "fixtures/portrait.jpg"));
		expect(source.includes("private location")).toBe(true);
		const { avatarUrl } = (await upload(alice, Buffer.concat([source, Buffer.alloc(2)])).expect(201)).body;
		const image = await get(alice, avatarUrl).expect(200);
		expect(inspect(image.body, "im.size, bool(im.getexif())")).toBe("(512, 256) False");
	});

	it("keeps the shades of a 16-bit grayscale PNG", async () => {
		const alice = await signUp("alice");
		const ramp = await readFile(join(__dirname, "fixtures/grayscale16.png"));

		const { avatarUrl } = (await upload(alice, ramp).expect(201)).body;

		// Black on the left to white on the right. WEBP is lossy, so round to the nearest quarter.
		const image = await get(alice, avatarUrl).expect(200);
		expect(inspect(image.body, "*[round(im.convert('L').getpixel((x, 32)) / 64) for x in (0, 64, 128, 192, 255)]"))
			.toBe("0 1 2 3 4");
	});

	it("limits attempts per account", async () => {
		const alice = await signUp("alice");
		for (let i = 0; i < 5; i++) await upload(alice, images.png).expect(201);
		await upload(alice, images.png).expect(429);
		await upload(await signUp("bob"), images.png).expect(201);
	});

	it("does not cache a failed range request", async () => {
		const alice = await signUp("alice");
		const { avatarUrl } = (await upload(alice, images.png).expect(201)).body;
		const res = await get(alice, avatarUrl).set("Range", "bytes=999999-").expect(416);
		expect(res.headers["cache-control"]).toBe("no-store");
	});

	it("accepts exactly 2 MiB and answers 413 for one byte more", async () => {
		const alice = await signUp("alice");
		const image = (size: number) => Buffer.concat([images.png, Buffer.alloc(size - images.png.length)]);

		await upload(alice, image(TWO_MIB)).expect(201);
		await upload(alice, image(TWO_MIB + 1)).expect(413);
	});

	it("answers 400 without a file, in the wrong field or with two files", async () => {
		const alice = await signUp("alice");
		const post = () => http().post("/api/users/me/avatar").set("Cookie", alice.cookie);

		await post().expect(400);
		await post().send({ avatar: "me.png" }).expect(400);
		await post().field("avatar", "me.png").expect(400);
		await post().attach("picture", images.png, "me.png").expect(400);
		await post().attach("avatar", images.png, "1.png").attach("avatar", images.png, "2.png").expect(400);
		expect(await readdir(dir)).toEqual([]);
	});

	it("rejects extra text fields alongside a valid file", async () => {
		const alice = await signUp("alice");

		await upload(alice, images.png).field("caption", "extra").expect(400);

		expect(await readdir(dir)).toEqual([]);
	});

	it("replaces the old file under a new URL", async () => {
		const alice = await signUp("alice");
		const first = (await upload(alice, images.png).expect(201)).body.avatarUrl;

		const second = (await upload(alice, images.webp).expect(201)).body.avatarUrl;

		expect(second).not.toBe(first);
		await get(alice, first).expect(404);
		expect(await readdir(dir)).toHaveLength(1);
	});

	it("leaves one file behind when uploads run in parallel", async () => {
		const alice = await signUp("alice");

		const uploads = [images.png, images.jpeg, images.webp, images.png, images.jpeg];
		await Promise.all(uploads.map((content) => upload(alice, content).expect(201)));

		expect(await readdir(dir)).toHaveLength(1);
		await get(alice, (await avatarUrlOf(alice))!).expect(200);
	});

	it("answers 401 and stores nothing when the session's user no longer exists", async () => {
		const alice = await signUp("alice");
		await resetDatabase(app);

		await upload(alice, images.png).expect(401);

		expect(await readdir(dir)).toEqual([]);
	});
});

describe("GET /api/users/avatars/:file", () => {
	it("needs a session", async () => {
		const alice = await signUp("alice");
		const { avatarUrl } = (await upload(alice, images.png).expect(201)).body;

		await http().get(avatarUrl).expect(401);
	});

	it("lets only the browser cache the image, and not guess its type", async () => {
		const alice = await signUp("alice");
		const { avatarUrl } = (await upload(alice, images.png).expect(201)).body;

		const res = await get(alice, avatarUrl).expect(200);

		expect(res.headers["cache-control"]).toMatch(/private/);
		expect(res.headers["cache-control"]).toMatch(/immutable/);
		expect(res.headers["x-content-type-options"]).toBe("nosniff");
	});

	it.each([
		["an unknown file", "00000000-0000-4000-8000-000000000000.png"],
		["a path out of the folder", "..%2F..%2Fpackage.json"],
		["an absolute path", "%2Fetc%2Fpasswd"],
		["a malformed name", "avatar"],
	])("answers 404 for %s", async (_label, file) => {
		const alice = await signUp("alice");

		await get(alice, `/api/users/avatars/${file}`).expect(404);
	});
});
