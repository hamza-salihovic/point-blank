import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { cookieHeader } from "./session-cookie";

export type Player = { id: string; cookie: string };
export const PASSWORD = "correct horse battery";

export function profileHarness(getApp: () => INestApplication) {
	function http() {
		return request(getApp().getHttpServer());
	}

	async function signUp(username: string): Promise<Player> {
		const res = await http()
			.post("/api/auth/register")
			.send({ username, email: `${username}@example.com`, password: PASSWORD })
			.expect(201);
		return { id: res.body.id, cookie: cookieHeader(res) };
	}

	return { http, signUp };
}
