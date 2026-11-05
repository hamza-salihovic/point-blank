import { Controller, Get, Header, NotFoundException } from "@nestjs/common";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PrismaService } from "./prisma/prisma.service";

@Controller("dev")
export class DevController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("users")
  async listUsers(): Promise<{ id: string; username: string }[]> {
    if (process.env.NODE_ENV === "production") {
      throw new NotFoundException();
    }

    return this.prisma.user.findMany({
      select: { id: true, username: true },
      orderBy: { username: "asc" },
    });
  }

  // Served here so the page shares an origin with /socket.io: from file://, the browser blocks
  // the polling handshake, because the Socket.IO server sends no CORS headers
  @Get("socket-test")
  @Header("Content-Type", "text/html; charset=utf-8")
  async socketTestPage(): Promise<string> {
    if (process.env.NODE_ENV === "production") {
      throw new NotFoundException();
    }

    return readFile(resolve(__dirname, "../dev/socket-test.html"), "utf8");
  }
}
