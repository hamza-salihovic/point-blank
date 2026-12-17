import type { INestApplication } from "@nestjs/common";
import type { ChatErrorCode, ChatErrorPayload, ChatMessagePayload } from "@pointblank/shared";
import { expect } from "vitest";
import { e2eHarness, type User } from "./e2e-helpers";
import type { TestPlayer } from "./socket-client";

export type { User } from "./e2e-helpers";

// Chat-specific e2e harness extending the shared user/socket/HTTP helpers.
export function chatHarness(context: () => { app: INestApplication; url: string }) {
  const base = e2eHarness(context);

  // Sends over the socket and resolves with the sender's own copy of the delivered message.
  // Waits for that copy specifically: in a conversation going both ways, the next
  // chat:message on the sender's socket can be the other user's earlier message.
  function send(from: TestPlayer, to: User, content: string): Promise<ChatMessagePayload> {
    const own = new Promise<ChatMessagePayload>((resolve, reject) => {
      const timer = setTimeout(() => {
        from.socket.off("chat:message", onMessage);
        reject(new Error(`No own copy of "${content}" within 2000ms`));
      }, 2000);
      function onMessage(message: ChatMessagePayload) {
        if (message.recipientUserId === to.id && message.content === content.trim()) {
          clearTimeout(timer);
          from.socket.off("chat:message", onMessage);
          resolve(message);
        }
      }
      from.socket.on("chat:message", onMessage);
    });
    from.emit("chat:send", { recipientUserId: to.id, content });
    return own;
  }

  async function refused(from: TestPlayer, recipientUserId: string, code: ChatErrorCode) {
    const error = await from.send<ChatErrorPayload>(
      "chat:send",
      { recipientUserId, content: "hello?" },
      "chat:error",
    );
    expect(error.code, "chat:error code").toBe(code);
    expect(typeof error.message, "chat:error message").toBe("string");
  }

  return { ...base, send, refused };
}
