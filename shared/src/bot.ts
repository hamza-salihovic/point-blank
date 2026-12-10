import { z } from "zod";

export const BOT_ID_PREFIX = "bot:" as const;

export const BOT_DIFFICULTIES = [
  "clueless",
  "easy",
  "normal",
  "hard",
  "gambler",
] as const;

/** Playstyle / difficulty presets supported by the single-player AI opponent. */
export const botDifficultySchema = z.enum(BOT_DIFFICULTIES);

export type BotDifficulty = z.infer<typeof botDifficultySchema>;

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = "normal";

/** Wire/match ID format for AI opponents: `"bot:<difficulty>"`. */
export const botIdSchema = z.templateLiteral([
  BOT_ID_PREFIX,
  botDifficultySchema,
]);

export type BotId = z.infer<typeof botIdSchema>;

const BOT_DIFFICULTY_SET: ReadonlySet<string> = new Set(BOT_DIFFICULTIES);

/** Builds the canonical `BotId` (`"bot:<difficulty>"`) for a bot difficulty preset. */
export function makeBotId(difficulty: BotDifficulty): BotId {
  if (!BOT_DIFFICULTY_SET.has(difficulty)) {
    throw new RangeError(`Unknown bot difficulty: "${String(difficulty)}".`);
  }
  return `${BOT_ID_PREFIX}${difficulty}`;
}

/** Extracts the `BotDifficulty` encoded in a `BotId` (or `null` for non-bot IDs). */
export function getBotDifficulty(id: BotId): BotDifficulty;
export function getBotDifficulty(id: string): BotDifficulty | null;
export function getBotDifficulty(id: string): BotDifficulty | null {
  if (!id.startsWith(BOT_ID_PREFIX)) {
    return null;
  }
  const difficulty = id.slice(BOT_ID_PREFIX.length);
  return BOT_DIFFICULTY_SET.has(difficulty)
    ? (difficulty as BotDifficulty)
    : null;
}

/** Type guard checking whether a player/actor ID identifies an AI opponent. */
export function isBotPlayer(id: string): id is BotId {
  return getBotDifficulty(id) !== null;
}

/**
 * Default human-readable labels for each bot preset.
 * Kept as a single lookup table so labels (or persona names) can be swapped in one place,
 * or overridden per difficulty in the frontend.
 */
export const BOT_DISPLAY_NAMES: Readonly<Record<BotDifficulty, string>> = {
  clueless: "CPU (Clueless)",
  easy: "CPU (Easy)",
  normal: "CPU (Normal)",
  hard: "CPU (Hard)",
  gambler: "CPU (Gambler)",
};

/** Returns the default display name for a bot ID or difficulty preset. */
export function getBotDisplayName(bot: BotId | BotDifficulty): string {
  const difficulty = getBotDifficulty(bot) ?? (bot as BotDifficulty);
  return BOT_DISPLAY_NAMES[difficulty];
}
