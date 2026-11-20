import { z } from "zod";

export const playerSchema = z.object({
  userId: z.string().uuid(),
  hp: z.number().int().min(0),
  roundWins: z.number().int().min(0),
});

export const shotTargetSchema = z.enum(["self", "opponent"]);
export const shellSchema = z.enum(["live", "blank"]);

export const lastActionSchema = z.object({
  shooterUserId: z.string().uuid(),
  target: shotTargetSchema,
  shell: shellSchema,
});

export const gameStateSchema = z.object({
  matchId: z.string().uuid(),
  players: z.tuple([playerSchema, playerSchema]),
  totalShells: z.number().int().nonnegative(),
  liveCount: z.number().int().nonnegative(),
  blankCount: z.number().int().nonnegative(),
  // True when these counts come from shells just dealt: match start, a new round, or a reload
  newLoadout: z.boolean(),
  currentTurnUserId: z.string().uuid(),
  lastAction: lastActionSchema.nullable(),
  round: z.number().int().min(1),
  roundsToWin: z.number().int().min(1), // 2 for best of 3
  roundWinnerUserId: z.string().uuid().nullable(), // set on the state that ends a round
  matchWinnerUserId: z.string().uuid().nullable(), // set on the state that ends the match
});

export type PlayerState = z.infer<typeof playerSchema>;
export type ShotTarget = z.infer<typeof shotTargetSchema>;
export type Shell = z.infer<typeof shellSchema>;
export type LastAction = z.infer<typeof lastActionSchema>;
export type GameState = z.infer<typeof gameStateSchema>;
