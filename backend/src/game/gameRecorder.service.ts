import { Injectable, Inject, type OnModuleInit, type OnModuleDestroy, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { MatchStatus } from "../generated/prisma/enums";
import type { Prisma } from "../generated/prisma/client";
import { GAME_EVENTS, type GameEvents } from "./events"
import {
	type MatchRecord,
	type MinimalMatchRecord,
	type MatchPlayer,
	type RoundRecord,

	isBotPlayer,
	type ShotOutcome,
	type RoundStart
} from "@pointblank/shared"
import * as fs from "node:fs"
import { join, resolve } from "node:path"


//where the record files go. Injected, so tests can use a temporary folder
export const MATCH_HISTORY_DIR = Symbol("MATCH_HISTORY_DIR");
//<repo>/match_history, from src/game as well as from dist/game
export const DEFAULT_MATCH_HISTORY_DIR = resolve(__dirname, "../../../match_history");

@Injectable()
export class GameRecorderService implements OnModuleInit, OnModuleDestroy {
	private unsubscribe?: () => void;
	private readonly logger = new Logger(GameRecorderService.name);

	private recordmap: Map<string, MatchRecord> = new Map<string, MatchRecord>()
	private writes: Promise<unknown> = Promise.resolve();

	constructor(private readonly prismaService: PrismaService,
		@Inject(GAME_EVENTS) private readonly events: GameEvents,
		@Inject(MATCH_HISTORY_DIR) private readonly dataPath: string) {}

	async onModuleInit(): Promise<void> {
		//update unfinished matches to be aborted
		await this.prismaService.match.updateMany({
			where: {status: MatchStatus.IN_PROGRESS},
			data: {status: MatchStatus.ABORTED }
		});

		const now: number = Date.now();

		//cleanup outdated db entries (>30 days)
		await this.prismaService.match.deleteMany({
			where: {startedAt: {lt: new Date(now - 30 * 24 * 60 * 60 * 1000)}}
		});

		//cleanup old records
		try {
			fs.mkdirSync(this.dataPath, {recursive: true});
			for (const file of fs.readdirSync(this.dataPath)) {
				const filePath = join(this.dataPath, file);
				try {
					if (fs.statSync(filePath).birthtime < new Date(now - 30 * 24 * 60 * 60 * 1000)) { //older than 30 days
						try {
							fs.rmSync(filePath);
						}
						catch {
							this.logger.warn("Recorder init: Error deleting old replay file " + file);
						}
					}
				}
				catch {
					this.logger.warn("Recorder init: Error getting stats of record file " + file + ". Skipping...");
				}
			}
		}
		catch {
			this.logger.error("Recorder init: Error cleaning up old replays");
		}

		this.unsubscribe = this.events.subscribe({
			matchStarted: ({ match, seed }) => {

				const minimalRecord: MinimalMatchRecord = {
					id: match.matchId,
					seed: seed ?? 0,
					isBotMatch: match.players.some(isBotPlayer),
					player1: {
						id: match.players[0],
						shots: 0
					},
					player2: {
						id: match.players[1],
						shots: 0
					},
					status: "IN_PROGRESS"
				};
				this.startRecord(minimalRecord);

				this.enqueue(() => this.prismaService.match.create({
					data: {
						id: match.matchId,
						seed: minimalRecord.seed,
						player1Id: this.isUserIdOrNull(minimalRecord.player1.id),
						player2Id: this.isUserIdOrNull( minimalRecord.player2.id),
						isBotMatch: minimalRecord.isBotMatch,
						status: MatchStatus.IN_PROGRESS,
						startedAt: match.startedAt
					}
				}));
			},
			matchUpdates: ({ match, updates, turn, timedOut, at }) => {
				void turn;
				void timedOut;
				void at;
				const record: MatchRecord|undefined = this.getRecord(match.matchId);
				if (record == undefined) {
					this.logger.error("Error getting record to update match " + match.matchId);
					return;
				}

				for (const update of updates) {
					switch (update.type) {
						case "shot_outcome": {
							const shotOutcome: ShotOutcome = update;
							const shooter: number = (shotOutcome.shooterId === record.player1?.id) ? 1 : 2;
							const target: number = (shotOutcome.targetId === record.player1?.id) ? 1 : 2;
							this.getRound(record, this.getCurrentRound(record)).push({type: "SHOOT", data: [shooter, target]});
							
							const shooterPlayer: MatchPlayer|null = shooter === 1 ? record.player1 : record.player2;
							if (shooterPlayer != null) {
								shooterPlayer.shots++;
							}
							break;
						}
						case "round_start": {
							const roundStart: RoundStart = update;
							
							record.rounds[roundStart.round] = [];
							break;
						}
					}
				}
			},
			matchEnded: ({ match, result, endedAt, durationMs }) => {
				const record: MatchRecord|undefined = this.getRecord(match.matchId);
				if (record == undefined) {
					this.logger.warn("Recorder: Cannot finish non-existing record for match " + match.matchId);
					return;
				}

				//aborted matches don't have winners
				record.status = result.kind === "terminated" ? "ABORTED" : "FINISHED";
				record.winner = result.kind === "terminated" ? null : result.winnerId;

				this.enqueue(() => this.finishRecord(match.matchId, endedAt, durationMs / 1000));
			},
		});
	}

	async onModuleDestroy(): Promise<void> {
		this.unsubscribe?.();
		await this.writes;
		this.recordmap.clear();
	}

	private enqueue(query: () => PromiseLike<unknown>): void {
		this.writes = this.writes
			.then(query)
			.catch((e: unknown) => this.logger.error("Recorder: Database write failed", e));
	}

	startRecord(data: MinimalMatchRecord): void {
		const newRecord: MatchRecord = {
			id: data.id,
			seed: data.seed,
			isBotMatch: data.isBotMatch,
			player1: data.player1,
			player2: data.player2,
			status: data.status,
			winner: null,
			rounds: {}
		}

		this.recordmap.set(newRecord.id, newRecord);
	}

	private isUserIdOrNull(id: string): string|null {
		return (isBotPlayer(id) ? null : id);
	}

	getRecord(id: string): MatchRecord | undefined {
		return this.recordmap.get(id);
	}

	getCurrentRound(record: MatchRecord): number {
		return Math.max(0, ...Object.keys(record.rounds).map(Number));
	}

	getRound(record: MatchRecord, round: number): RoundRecord {
		return record.rounds[round] ??= [];
	}

	async finishRecord(id: string, endTime: Date, matchDuration: number): Promise<void> {
		//write match history to file
		const record = this.recordmap.get(id);
		if (record === undefined) {
			return;
		}
		this.recordmap.delete(id);

		try {
			await fs.promises.writeFile(join(this.dataPath, id), JSON.stringify(record, null, "\t"));
		}
		catch (e) {
			this.logger.error("Recorder: Unable to commit record of match " + id + " to file", e);
		}

		const writes: Prisma.PrismaPromise<unknown>[] = [
			this.prismaService.match.update({
				where: {id},
				data: {
					status: record.status,
					finishedAt: endTime,
					winnerId: record.winner == null ? null : (isBotPlayer(record.winner) ? null : record.winner)
				}
			})
		];

		//update prisma stats. An aborted match counts for nobody
		if (record.status === "FINISHED") {
			const playtime = Math.floor(matchDuration);
			for (const player of [record.player1, record.player2]) {
				if (player == null || isBotPlayer(player.id)) {
					continue;
				}
				const won = record.winner === player.id ? 1 : 0;
				const stats = record.isBotMatch
					? {sp_gamesWon: won, sp_gamesLost: 1 - won, sp_playtime: playtime, sp_shotsFired: player.shots}
					: {mp_gamesWon: won, mp_gamesLost: 1 - won, mp_playtime: playtime, mp_shotsFired: player.shots};
				writes.push(this.prismaService.stats.upsert({
					where: {userId: player.id},
					update: Object.fromEntries(Object.entries(stats).map(([key, n]) => [key, {increment: n}])),
					create: {userId: player.id, ...stats}
				}));
			}
		}

		await this.prismaService.$transaction(writes);
	}
}