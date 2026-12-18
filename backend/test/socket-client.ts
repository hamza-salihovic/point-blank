import type { INestApplication } from "@nestjs/common";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";

export type Received = { event: string; payload: unknown };

// Starts the app on a free port and returns its base URL
export async function listen(app: INestApplication): Promise<string> {
  await app.listen(0, "127.0.0.1");
  const { port } = app.getHttpServer().address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

// Gives in-flight socket messages time to arrive, before asserting that nothing did
export function settle(ms = 100): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// A real Socket.IO client that records every event the server sends it
export class TestPlayer {
  readonly received: Received[] = [];

  private constructor(readonly socket: Socket) {
    socket.onAny((event: string, payload: unknown) => {
      this.received.push({ event, payload });
    });
  }

  // `cookie` is sent as the handshake's Cookie header, like a browser sends the session cookie
  static async connect(url: string, cookie?: string): Promise<TestPlayer> {
    const socket = io(url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      extraHeaders: cookie ? { cookie } : undefined,
    });
    const player = new TestPlayer(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    return player;
  }

  get socketId(): string {
    if (!this.socket.id) {
      throw new Error("Socket is not connected");
    }
    return this.socket.id;
  }

  emit(event: string, payload: unknown): void {
    this.socket.emit(event, payload);
  }

  // Emits `event` and resolves with the payload of the next `reply` event
  async send<T = unknown>(event: string, payload: unknown, reply: string): Promise<T> {
    const response = this.next<T>(reply);
    this.emit(event, payload);
    return response;
  }

  // The payload of the next `event` from now on; fails after `timeoutMs`
  next<T = unknown>(event: string, timeoutMs = 2000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const onEvent = (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      };
      const timer = setTimeout(() => {
        this.socket.off(event, onEvent);
        reject(new Error(`No "${event}" within ${timeoutMs}ms`));
      }, timeoutMs);
      this.socket.once(event, onEvent);
    });
  }

  // Resolves with the first truthy check(): at once if what this player has received already
  // passes, otherwise on the event that makes it pass. The constructor registered the first onAny
  // listener, so `received` already holds each new event when check() runs. Fails after
  // `timeoutMs`, like next(), naming the events that did arrive.
  waitFor<T>(
    check: () => T | undefined | false,
    description: string,
    timeoutMs = 2000,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const immediate = check();
      if (immediate) {
        resolve(immediate);
        return;
      }
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.offAny(onAny);
      };
      const onAny = () => {
        try {
          const matched = check();
          if (matched) {
            cleanup();
            resolve(matched);
          }
        } catch (error) {
          cleanup();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        const events = this.received.map((r) => r.event).join(", ") || "none";
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for ${description}; received: ${events}`));
      }, timeoutMs);
      this.socket.onAny(onAny);
    });
  }

  // Names of the events received after `mark` (a previous `received.length`)
  eventsSince(mark: number): string[] {
    return this.received.slice(mark).map((r) => r.event);
  }

  disconnect(): void {
    this.socket.disconnect();
  }
}
