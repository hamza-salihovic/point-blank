import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { ChatCleanup } from "./chat-cleanup";

// A PrismaService whose deleteMany stays pending until the test releases it
function slowPrisma() {
  let release: (result: { count: number }) => void = () => {};
  const deleteMany = vi.fn(
    () =>
      new Promise<{ count: number }>((resolve) => {
        release = resolve;
      }),
  );
  const prisma = { chatMessage: { deleteMany } } as unknown as PrismaService;
  return { prisma, deleteMany, release: (count: number) => release({ count }) };
}

describe("ChatCleanup", () => {
  it("starts the first cleanup at startup without making startup wait for it", () => {
    const { prisma, deleteMany } = slowPrisma();
    const cleanup = new ChatCleanup(prisma, 60_000);

    expect(cleanup.onApplicationBootstrap(), "returns at once").toBeUndefined();
    expect(deleteMany, "already running").toHaveBeenCalledTimes(1);
    void cleanup.onModuleDestroy();
  });

  it("waits for a cleanup that is still running before it shuts down", async () => {
    const { prisma, release } = slowPrisma();
    const cleanup = new ChatCleanup(prisma, 60_000);
    cleanup.onApplicationBootstrap();

    let closed = false;
    const destroyed = Promise.resolve(cleanup.onModuleDestroy()).then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(closed, "the DELETE is still running").toBe(false);

    release(0);
    await destroyed;
    expect(closed, "closed once it finished").toBe(true);
  });
});
