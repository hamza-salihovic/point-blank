import { z } from "zod"
import { playerIdSchema } from "./game-state";

// ---------- components ----------

export const actionTypeSchema = z.enum(["SHOOT", "ITEM"]);
export const recorderMatchStatusSchema = z.enum(["STARTING", "IN_PROGRESS", "FINISHED", "ABORTED"]);

export const actionSchema = z.object({
	type: actionTypeSchema,
	data: z.array(z.number().int()).length(2)
});
export const roundRecordSchema = z.array(actionSchema);
export const matchPlayerSchema = z.object({
	id: playerIdSchema,
	shots: z.number().int().min(0)
});

export type ActionType = z.infer<typeof actionTypeSchema>;
export type RecorderMatchStatus = z.infer<typeof recorderMatchStatusSchema>;
export type Action = z.infer<typeof actionSchema>;
export type RoundRecord = z.infer<typeof roundRecordSchema>;
export type MatchPlayer = z.infer<typeof matchPlayerSchema>;

// ---------- objects ----------

export const minimalMatchRecordSchema = z.object({
	id: z.string().uuid(),
	seed: z.number().int(),
	isBotMatch: z.boolean(),
	player1: matchPlayerSchema,
	player2: matchPlayerSchema,
	status: recorderMatchStatusSchema,
});

export const matchRecordSchema = z.object({
	id: z.string().uuid(),
	seed: z.number().int(),
	isBotMatch: z.boolean(),
	player1: matchPlayerSchema,
	player2: matchPlayerSchema,
	status: recorderMatchStatusSchema,
	winner: playerIdSchema.nullable(),
	rounds: z.record(z.number().int().min(0), roundRecordSchema)
});

export type MinimalMatchRecord = z.infer<typeof minimalMatchRecordSchema>;
export type MatchRecord = z.infer<typeof matchRecordSchema>;