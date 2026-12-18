import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { makeBotId, type GameUpdate, type MatchResult, type PlayerId } from "@pointblank/shared";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { GameEventBus, type MatchInfo } from "./events";
import { GameRecorderService } from "./gameRecorder.service";

const ALICE = "00000000-0000-4000-8000-000000000001";
const BOB = "00000000-0000-4000-8000-000000000002";
const BOT = makeBotId("normal");

// Stands in for the database: every write is a spy
const prisma = {
  match: { updateMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  stats: { upsert: vi.fn() },
  $transaction: vi.fn(),
};

let dir: string;
let bus: GameEventBus;
let recorder: GameRecorderService;
let errors: MockInstance<Logger["error"]>;

beforeEach(async () => {
  vi.resetAllMocks();
  errors = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  dir = fs.mkdtempSync(join(tmpdir(), "recorder-"));
  bus = new GameEventBus();
  recorder = new GameRecorderService(prisma as unknown as PrismaService, bus, dir);
  await recorder.onModuleInit();
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true });
});

function start(players: [PlayerId, PlayerId]): MatchInfo {
  const match = { matchId: randomUUID(), roomId: "room", players, startedAt: new Date(0) };
  bus.publish("matchStarted", { match, seed: 7 });
  send(match, { type: "round_start", round: 1, hp: {} });
  return match;
}

function send(match: MatchInfo, ...updates: GameUpdate[]): void {
  bus.publish("matchUpdates", { match, updates, turn: 1, timedOut: false, at: new Date(0) });
}

function shot(shooterId: PlayerId, targetId: PlayerId): GameUpdate {
  return { type: "shot_outcome", shooterId, targetId, shell: "blank", targetHp: 3 };
}

function end(match: MatchInfo, result: MatchResult, durationMs = 12_000): void {
  bus.publish("matchEnded", { match, result, endedAt: new Date(1), durationMs });
}

const wonBy = (winnerId: PlayerId): MatchResult => ({ kind: "completed", winnerId, roundWins: {} });
const readRecord = (match: MatchInfo) =>
  JSON.parse(fs.readFileSync(join(dir, match.matchId), "utf8"));

// onModuleDestroy waits for every queued write
const flush = () => recorder.onModuleDestroy();

it("records the shooter and the target of every shot", async () => {
  const match = start([ALICE, BOB]);
  send(match, shot(ALICE, BOB));
  send(match, shot(ALICE, ALICE));
  send(match, shot(BOB, ALICE), { type: "round_start", round: 2, hp: {} });
  send(match, shot(BOB, BOB));
  end(match, wonBy(ALICE));
  await flush();

  const { rounds, player1, player2 } = readRecord(match);
  expect(rounds["1"].map((action: { data: number[] }) => action.data)).toEqual([[1, 2], [1, 1], [2, 1]]);
  expect(rounds["2"].map((action: { data: number[] }) => action.data)).toEqual([[2, 2]]);
  expect([player1.shots, player2.shots]).toEqual([2, 2]);
});

it("keeps two matches at the same time apart", async () => {
  const first = start([ALICE, BOB]);
  const second = start([BOB, ALICE]);
  send(first, shot(ALICE, BOB));
  send(second, shot(BOB, BOB));
  end(second, wonBy(BOB));
  end(first, wonBy(ALICE));
  await flush();

  expect(readRecord(first).rounds["1"]).toEqual([{ type: "SHOOT", data: [1, 2] }]);
  expect(readRecord(second).rounds["1"]).toEqual([{ type: "SHOOT", data: [1, 1] }]);
});

it.each([
  { name: "the player", winner: ALICE, winnerId: ALICE, won: 1 },
  { name: "the bot", winner: BOT, winnerId: null, won: 0 },
])("never writes a bot ID to the database when $name wins", async ({ winner, winnerId, won }) => {
  const match = start([ALICE, BOT]);
  send(match, shot(ALICE, BOT));
  end(match, wonBy(winner), 12_600);
  await flush();

  expect(prisma.match.create).toHaveBeenCalledExactlyOnceWith({
    data: expect.objectContaining({ player1Id: ALICE, player2Id: null, isBotMatch: true }),
  });
  expect(prisma.match.update).toHaveBeenCalledExactlyOnceWith({
    where: { id: match.matchId },
    data: { status: "FINISHED", finishedAt: new Date(1), winnerId },
  });
  expect(prisma.stats.upsert).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      create: { userId: ALICE, sp_gamesWon: won, sp_gamesLost: 1 - won, sp_playtime: 12, sp_shotsFired: 1 },
    }),
  );
});

it("saves a terminated match as aborted, without stats", async () => {
  const match = start([ALICE, BOB]);
  send(match, shot(ALICE, BOB));
  end(match, { kind: "terminated", reason: "server_error" });
  await flush();

  expect(prisma.match.update).toHaveBeenCalledExactlyOnceWith({
    where: { id: match.matchId },
    data: { status: "ABORTED", finishedAt: new Date(1), winnerId: null },
  });
  expect(prisma.stats.upsert).not.toHaveBeenCalled();
});

it("writes the match and both players' stats in one transaction", async () => {
  prisma.match.update.mockReturnValue("match");
  prisma.stats.upsert.mockReturnValueOnce("alice").mockReturnValueOnce("bob");
  end(start([ALICE, BOB]), wonBy(ALICE));
  await flush();

  expect(prisma.$transaction).toHaveBeenCalledExactlyOnceWith(["match", "alice", "bob"]);
});

it("logs a failed database write and still saves the next match", async () => {
  prisma.$transaction.mockRejectedValueOnce(new Error("database down"));
  end(start([ALICE, BOB]), wonBy(ALICE));
  end(start([ALICE, BOB]), wonBy(BOB));
  await flush();

  expect(errors).toHaveBeenCalledExactlyOnceWith(
    expect.any(String),
    expect.objectContaining({ message: "database down" }),
  );
  expect(prisma.$transaction).toHaveBeenCalledTimes(2);
});

it("logs a record file it can't write and still saves the match", async () => {
  const match = start([ALICE, BOB]);
  fs.mkdirSync(join(dir, match.matchId)); // a folder where the file should go
  end(match, wonBy(ALICE));
  await flush();

  expect(errors).toHaveBeenCalledOnce();
  expect(prisma.$transaction).toHaveBeenCalledOnce();
});