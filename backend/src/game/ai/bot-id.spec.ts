// Tests @pointblank/shared's bot identity helpers and schemas (shared has no test runner of its own)
import {
  BOT_DIFFICULTIES,
  BOT_DISPLAY_NAMES,
  botIdSchema,
  getBotDifficulty,
  getBotDisplayName,
  isBotPlayer,
  makeBotId,
  perPlayerIntSchema,
  playerIdSchema,
  type BotDifficulty,
  type BotId,
} from "@pointblank/shared";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";

const HUMAN_UUID = "a2fd3bcc-3e20-4bc2-8ef7-31481a4c8aa0";

describe("bot ID helpers & schema", () => {
  it("builds, parses, and formats bot IDs for every difficulty", () => {
    for (const difficulty of BOT_DIFFICULTIES) {
      const id = makeBotId(difficulty);
      expect(id).toBe(`bot:${difficulty}`);
      expect(isBotPlayer(id)).toBe(true);
      expect(getBotDifficulty(id)).toBe(difficulty);
      expect(botIdSchema.safeParse(id)).toEqual({ success: true, data: id });
      expect(getBotDisplayName(difficulty)).toBe(BOT_DISPLAY_NAMES[difficulty]);
      expect(getBotDisplayName(id)).toBe(BOT_DISPLAY_NAMES[difficulty]);
    }
  });

  it("rejects unknown difficulties in makeBotId and malformed IDs consistently", () => {
    for (const invalid of ["", "bogus", "NORMAL", "toString"]) {
      expect(() => makeBotId(invalid as BotDifficulty)).toThrow(RangeError);
    }

    for (const id of [
      HUMAN_UUID,
      "",
      "normal",
      "bot:",
      "Bot:normal",
      "bot:bogus",
      "bot:toString",
      "bot:normal:1",
    ]) {
      expect(isBotPlayer(id)).toBe(false);
      expect(getBotDifficulty(id)).toBeNull();
      expect(botIdSchema.safeParse(id).success).toBe(false);
    }
  });

  it("integrates with playerIdSchema, perPlayerIntSchema, and BotId type inference", () => {
    const botId = makeBotId("hard");
    expect(playerIdSchema.safeParse(HUMAN_UUID).success).toBe(true);
    expect(playerIdSchema.safeParse(botId).success).toBe(true);
    expect(
      perPlayerIntSchema.safeParse({ [HUMAN_UUID]: 3, [botId]: 2 }).success,
    ).toBe(true);
    expectTypeOf<z.infer<typeof botIdSchema>>().toEqualTypeOf<BotId>();
  });
});
