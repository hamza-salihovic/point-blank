import { JwtService } from "@nestjs/jwt";
import type { Server } from "socket.io";
import { describe, expect, it, vi } from "vitest";
import { SocketAuth } from "./socket-auth";

// Two gateways on one port share one Socket.IO server, and each installs the check
describe("SocketAuth.install", () => {
  it("adds the handshake check once per server, even from two instances", () => {
    const jwt = new JwtService({ secret: "test" });
    const server = { use: vi.fn() } as unknown as Server;
    const other = { use: vi.fn() } as unknown as Server;

    new SocketAuth(jwt).install(server);
    new SocketAuth(jwt).install(server);
    new SocketAuth(jwt).install(other);

    expect(server.use, "shared server").toHaveBeenCalledTimes(1);
    expect(other.use, "another server").toHaveBeenCalledTimes(1);
  });
});
