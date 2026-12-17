import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { makeBotId, type GameUpdate, type MatchResult, type PlayerId } from "@pointblank/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { GameEngine, RandomDealer } from "../src/game/engine";
import { GameEventBus, type MatchInfo } from "../src/game/events";
import { MATCH_HISTORY_DIR } from "../src/game/gameRecorder.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";

const BOT = makeBotId("normal");
const SEED = 1234;
const DAY_MS = 24 * 60 * 60 * 1000;

// Never the real match_history: the cleanup test deletes everything in it
let dir: string;
let app: INestApplication;
let prisma: PrismaService;
let bus: GameEventBus;
let alice: string;
let bob: string;

beforeAll(async () => {
  dir = fs.mkdtempSync(join(tmpdir(), "recorder-"));
  app = await createRecorderApp();
  prisma = app.get(PrismaService);
  bus = app.get(GameEventBus, { strict: false });
});

afterAll(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true });
});

beforeEach(async () => {
  await resetDatabase(app);
  [alice, bob] = await Promise.all(["alice", "bob"].map(createUser));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const createRecorderApp = () =>
  createTestApp((builder) => builder.overrideProvider(MATCH_HISTORY_DIR).useValue(dir));

async function createUser(username: string): Promise<string> {
  const { id } = await prisma.user.create({
    data: { username, email: `${username}@example.com`, passwordHash: "unused" },
  });
  return id;
}

// Plays a match on the real engine and publishes it like GameService does. Without `forfeit` it
// runs until someone wins; with it, the second player gives up after one shot.
async function play(
  players: [PlayerId, PlayerId],
  { forfeit = false, durationMs = 12_600 } = {},
): Promise<{ match: MatchInfo; result: MatchResult; shots: number }> {
  const match = { matchId: randomUUID(), roomId: "room", players, startedAt: new Date() };
  const { engine, updates: opening } = GameEngine.start(players, {}, new RandomDealer({ seed: SEED }));
  const publish = (updates: readonly GameUpdate[]) =>
    bus.publish("matchUpdates", { match, updates, turn: 1, timedOut: false, at: new Date() });

  bus.publish("matchStarted", { match, seed: engine.seed });
  publish(opening);
  let batch = opening;
  let shots = 0;
  for (let last = batch.at(-1); last?.type === "turn_start"; last = batch.at(-1)) {
    if (forfeit && shots === 1) {
      batch = engine.forfeit(players[1]);
    } else {
      const action = engine.shoot(last.playerId, shots % 3 === 0 ? "self" : "opponent");
      if (!action.ok) {
        throw new Error(action.error);
      }
      batch = action.updates;
      shots++;
    }
    publish(batch);
  }
  const end = batch.at(-1);
  if (end?.type !== "match_end") {
    throw new Error("The match did not end");
  }
  await finish(match, end.result, durationMs);
  return { match, result: end.result, shots };
}

async function finish(match: MatchInfo, result: MatchResult, durationMs: number): Promise<void> {
  bus.publish("matchEnded", { match, result, endedAt: new Date(), durationMs });
  // The stats are saved in the same transaction as the status
  await vi.waitFor(async () =>
    expect(["FINISHED", "ABORTED"]).toContain((await findMatch(match))?.status),
  );
}

const findMatch = (match: MatchInfo) => prisma.match.findUnique({ where: { id: match.matchId } });
const findStats = (userId: string) => prisma.stats.findUnique({ where: { userId } });

it.each([{ forfeit: false }, { forfeit: true }])(
  "saves one FINISHED match and both players' stats (forfeit: $forfeit)",
  async (options) => {
    const { match, result, shots } = await play([alice, bob], options);
    const winnerId = result.kind === "terminated" ? null : result.winnerId;

    expect(await prisma.match.count()).toBe(1);
    expect(await findMatch(match)).toMatchObject({
      status: "FINISHED", seed: SEED, isBotMatch: false, player1Id: alice, player2Id: bob, winnerId,
    });
    const stats = await prisma.stats.findMany();
    expect(stats).toHaveLength(2);
    expect(stats.reduce((sum, row) => sum + row.mp_shotsFired, 0)).toBe(shots);
    for (const row of stats) {
      const won = row.userId === winnerId ? 1 : 0;
      expect(row).toMatchObject({ mp_gamesWon: won, mp_gamesLost: 1 - won, mp_playtime: 12, sp_playtime: 0 });
    }
  },
);

it("adds a second match to the stats of the first", async () => {
  await play([alice, bob], { forfeit: true });
  await play([alice, bob], { forfeit: true });

  expect(await findStats(alice)).toMatchObject({ mp_gamesWon: 2, mp_gamesLost: 0, mp_playtime: 24 });
  expect(await findStats(bob)).toMatchObject({ mp_gamesWon: 0, mp_gamesLost: 2, mp_playtime: 24 });
});

it("saves a bot match without the bot", async () => {
  const { match, result } = await play([alice, BOT]);
  const aliceWon = result.kind !== "terminated" && result.winnerId === alice;

  expect(await findMatch(match)).toMatchObject({
    status: "FINISHED", isBotMatch: true, player1Id: alice, player2Id: null, winnerId: aliceWon ? alice : null,
  });
  expect(await prisma.stats.count()).toBe(1);
  expect(await findStats(alice)).toMatchObject({ sp_playtime: 12, mp_playtime: 0, mp_gamesWon: 0, mp_gamesLost: 0 });
});

it("saves a bot match the bot won, with no winner", async () => {
  const match = { matchId: randomUUID(), roomId: "room", players: [alice, BOT] as const, startedAt: new Date() };
  bus.publish("matchStarted", { match, seed: SEED });
  await finish(match, { kind: "completed", winnerId: BOT, roundWins: {} }, 1000);

  expect(await findMatch(match)).toMatchObject({ status: "FINISHED", winnerId: null });
  expect(await findStats(alice)).toMatchObject({ sp_gamesWon: 0, sp_gamesLost: 1 });
});

it("saves a terminated match as ABORTED and counts it for nobody", async () => {
  const match = { matchId: randomUUID(), roomId: "room", players: [alice, bob] as const, startedAt: new Date() };
  bus.publish("matchStarted", { match, seed: SEED });
  await finish(match, { kind: "terminated", reason: "server_error" }, 1000);

  expect(await findMatch(match)).toMatchObject({ status: "ABORTED", winnerId: null });
  expect(await prisma.stats.count()).toBe(0);
});

it("writes a record the engine can replay to the same result", async () => {
  const { match, result } = await play([alice, bob]);
  const record = JSON.parse(fs.readFileSync(join(dir, match.matchId), "utf8"));
  const players = [record.player1.id, record.player2.id] as const;

  const { engine } = GameEngine.start(players, {}, new RandomDealer({ seed: record.seed }));
  const rounds = Object.values(record.rounds as Record<string, { data: [number, number] }[]>);
  let last: GameUpdate | undefined;
  for (const { data: [shooter, target] } of rounds.flat()) {
    const action = engine.shoot(players[shooter - 1], shooter === target ? "self" : "opponent");
    if (!action.ok) {
      throw new Error(`The engine refused a recorded shot: ${action.error}`);
    }
    last = action.updates.at(-1);
  }

  expect(last).toEqual({ type: "match_end", result });
});

it("on startup aborts unfinished matches and deletes everything older than 30 days", async () => {
  const unfinished = await prisma.match.create({ data: { seed: 1, status: "IN_PROGRESS" } });
  const old = await prisma.match.create({
    data: { seed: 1, status: "FINISHED", startedAt: new Date(Date.now() - 31 * DAY_MS) },
  });
  const file = join(dir, randomUUID());
  fs.writeFileSync(file, "{}");
  const expired = join(dir, randomUUID());
  fs.writeFileSync(expired, "{}");
  const lastWrite = new Date(Date.now() - 31 * DAY_MS);
  fs.utimesSync(expired, lastWrite, lastWrite);

  await (await createRecorderApp()).close();
  expect(await prisma.match.findUnique({ where: { id: unfinished.id } })).toMatchObject({ status: "ABORTED" });
  expect(await prisma.match.findUnique({ where: { id: old.id } })).toBeNull();
  expect(fs.existsSync(expired)).toBe(false);
  expect(fs.existsSync(file), "a new record stays").toBe(true);

  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * DAY_MS);
  await (await createRecorderApp()).close();
  expect(fs.existsSync(file), "31 days later it is gone").toBe(false);
});