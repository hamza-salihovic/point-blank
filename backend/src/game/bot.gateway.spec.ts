import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import {
  gameErrorSchema,
  gamePlayerReconnectedSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  getBotDifficulty,
  isBotPlayer,
  runningMatchSnapshotSchema,
  type BotDifficulty,
  type BotId,
  type GameErrorCode,
  type GamePlayerReconnectedPayload,
  type GameSnapshotPayload,
  type GameUpdatesPayload,
  type LobbyErrorPayload,
  type LobbyPlayBotInput,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
  type RunningMatchSnapshot,
  type Shell,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastTurn, shoot, shotRefused } from "../../test/game-shots";
import { expectLifecycle, GameEventLog, publishedBatches, receivedBatches } from "../../test/game-events";
import { scriptedDealer } from "../../test/scripted-dealer";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { Bot, BotSession } from "./ai";
import { GameEngine } from "./engine";
import { GameModule } from "./game.module";
import {
  BOT_FACTORY,
  DEALER_FACTORY,
  type BotFactory,
  type DealerFactory,
} from "./game.tokens";
import { MATCH_CLOCK, type MatchClockConfig } from "./match-clock";

// Real Socket.IO server and clients: each test starts a fresh GameModule app with its own options
let app: INestApplication | undefined;
let url: string;
const players: TestPlayer[] = [];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BOT_ROOM_ID = /^bot-[0-9a-f]{12}$/;
// A turn clock long enough that it never fires in these tests, and a short away budget
const TEST_CLOCK: MatchClockConfig = { turnMs: 10_000, roundHeadStartMs: 0, awayBudgetMs: 300, minAwayChargeMs: 0 };
const sixLive: Shell[] = Array<Shell>(6).fill("live");

// Returns a fresh scripted dealer for each match started on this app
function scripted(loadouts: Shell[][], starter: 0 | 1 = 0): DealerFactory {
  return () => scriptedDealer(loadouts, starter);
}

// Fast, deterministic BotSession factory with a configurable thinking delay
function instantBotFactory(delayMs: number | (() => number) = 0): BotFactory {
  const resolveDelay = typeof delayMs === "function" ? delayMs : () => delayMs;
  return (difficulty, handlers) =>
    new BotSession(new Bot(difficulty), handlers, resolveDelay);
}

// Wraps BotSession's onShoot handler so tests can assert whether and how often the bot fired
function spyingBotFactory(delayMs: number | (() => number)) {
  const resolveDelay = typeof delayMs === "function" ? delayMs : () => delayMs;
  const onShoot = vi.fn();
  const factory: BotFactory = (difficulty, handlers) =>
    new BotSession(
      new Bot(difficulty),
      {
        onShoot: (target) => {
          onShoot(target);
          handlers.onShoot(target);
        },
        onError: handlers.onError,
      },
      resolveDelay,
    );
  return { factory, onShoot };
}

type StartAppOptions = {
  dealerFactory?: DealerFactory;
  /** Defaults to `instantBotFactory(0)`; pass `"production"` to keep GameModule's real provider. */
  botFactory?: BotFactory | "production";
  awayBudgetMs?: number;
};

// Boots a fresh GameModule on a free port with deterministic defaults
async function startApp(options: StartAppOptions = {}): Promise<void> {
  const dealerFactory = options.dealerFactory ?? scripted([["live", "blank"]], 0);
  let builder = Test.createTestingModule({ imports: [GameModule] })
    .overrideProvider(MATCH_CLOCK)
    .useValue({ ...TEST_CLOCK, awayBudgetMs: options.awayBudgetMs ?? TEST_CLOCK.awayBudgetMs })
    .overrideProvider(DEALER_FACTORY)
    .useValue(dealerFactory);
  if (options.botFactory !== "production") {
    builder = builder
      .overrideProvider(BOT_FACTORY)
      .useValue(options.botFactory ?? instantBotFactory(0));
  }
  app = (await builder.compile()).createNestApplication({ logger: false });
  url = await listen(app);
}

// Closes the running Nest app once (safe to call from tests before afterEach)
async function closeApp(): Promise<void> {
  const current = app;
  app = undefined;
  await current?.close();
}

const jwt = new JwtService({ secret: process.env.JWT_SECRET });

// Connects as a logged-in user: a fresh user id per player unless one is given
async function connect(userId: string = randomUUID()): Promise<TestPlayer> {
  const token = await jwt.signAsync({ sub: userId });
  const player = await TestPlayer.connect(url, `${AUTH_COOKIE}=${token}`);
  players.push(player);
  return player;
}

// All game:updates payloads received by `player` from `mark` onward
function gameUpdatesSince(player: TestPlayer, mark = 0): GameUpdatesPayload[] {
  return player.received
    .slice(mark)
    .filter((entry) => entry.event === "game:updates")
    .map((entry) => entry.payload as GameUpdatesPayload);
}

// Emits lobby:play_bot and resolves once room_created, room_updated, and the opening game:updates arrive
async function startBotMatch(
  player: TestPlayer,
  payload: LobbyPlayBotInput = {},
) {
  const mark = player.received.length;
  player.emit("lobby:play_bot", payload);

  const started = await player.waitFor(() => {
    const slice = player.received.slice(mark);
    const created = slice.find((e) => e.event === "lobby:room_created")
      ?.payload as LobbyRoomPayload | undefined;
    const updated = slice.find((e) => e.event === "lobby:room_updated")
      ?.payload as LobbyRoomUpdatedPayload | undefined;
    const opening = slice.find((e) => e.event === "game:updates")
      ?.payload as GameUpdatesPayload | undefined;
    return created && updated && opening ? { created, updated, opening } : undefined;
  }, "bot match start events");

  return {
    mark,
    created: started.created,
    updated: started.updated,
    opening: started.opening,
    roomId: started.created.roomId,
    humanId: started.updated.players[0],
    botId: started.updated.players[1] as BotId,
    matchId: started.opening.matchId,
  };
}

// Waits for a reconnecting/stand-in socket to receive snapshot, player_reconnected, and the next bot shot
function waitForResumeAndBotShot(player: TestPlayer) {
  return player.waitFor(() => {
    const snapshot = player.received.find((e) => e.event === "game:snapshot")
      ?.payload as GameSnapshotPayload | undefined;
    const playerBack = player.received.find((e) => e.event === "game:player_reconnected")
      ?.payload as GamePlayerReconnectedPayload | undefined;
    const botShot = player.received.find((e) => e.event === "game:updates")
      ?.payload as GameUpdatesPayload | undefined;
    return snapshot && playerBack && botShot ? { snapshot, playerBack, botShot } : undefined;
  }, "snapshot, player_reconnected, and bot shot");
}

// Verifies the room is gone and (when given) the human is unseated and can start a new bot match
async function expectRoomClosed(roomId: string, human?: TestPlayer): Promise<void> {
  const outsider = await connect();
  await expect(
    outsider.send<LobbyErrorPayload>("lobby:join_room", { roomId }, "lobby:error"),
  ).resolves.toEqual({ message: "Room does not exist" });
  if (human) {
    await expect(startBotMatch(human, { difficulty: "normal" })).resolves.toBeDefined();
  }
}

// A game:updates batch of a running match: the turn clock's fields are checked elsewhere
function runningBatch(matchId: string, updates: unknown[]) {
  return {
    matchId,
    updates,
    turnRemainingMs: expect.any(Number),
    timedOut: false,
    turn: expect.any(Number),
  };
}

// The batch that ends a match with server_error
function terminatedBatch(matchId: string) {
  return {
    matchId,
    updates: [{ type: "match_end", result: { kind: "terminated", reason: "server_error" } }],
    turnRemainingMs: null,
    timedOut: false,
    turn: null,
  };
}

function gameError(code: GameErrorCode) {
  return { code, message: expect.any(String) };
}

// Asserts that no private engine properties (hidden shell order or seed) appear anywhere in a payload
function expectNoPrivateEngineFields(value: unknown): void {
  const seen = new Set<object>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) {
      return;
    }
    seen.add(node);
    expect(node).not.toHaveProperty("shells");
    expect(node).not.toHaveProperty("magazine");
    expect(node).not.toHaveProperty("seed");
    for (const child of Object.values(node as Record<string, unknown>)) {
      walk(child);
    }
  };
  walk(value);
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const player of players.splice(0)) {
    player.disconnect();
  }
  await closeApp();
});

describe("lobby:play_bot", () => {
  it("defaults to normal difficulty with GameModule's production BOT_FACTORY and emits opening updates without private fields", async () => {
    await startApp({ botFactory: "production" });
    const human = await connect();

    const { created, updated, opening, roomId, humanId, botId, matchId } =
      await startBotMatch(human, {});

    expect(roomId).toMatch(BOT_ROOM_ID);
    expect(created).toEqual({ roomId });
    expect(updated).toEqual({ roomId, players: [humanId, "bot:normal"] });
    expect(botId).toBe("bot:normal");
    expect(human.eventsSince(0)).toEqual([
      "lobby:room_created",
      "lobby:room_updated",
      "game:updates",
    ]);

    expect(gameUpdatesSchema.safeParse(opening).success).toBe(true);
    expect(matchId).toMatch(UUID);
    expect(opening.updates).toEqual([
      { type: "match_start", players: [humanId, "bot:normal"], maxRounds: 3 },
      { type: "round_start", round: 1, hp: { [humanId]: 3, "bot:normal": 3 } },
      { type: "loadout_announcement", shellCounts: { live: 1, blank: 1 } },
      { type: "turn_start", playerId: humanId },
    ]);
    expectNoPrivateEngineFields(opening);
  });

  it("respects an explicit difficulty and passes it to BOT_FACTORY", async () => {
    const requested: BotDifficulty[] = [];
    const instant = instantBotFactory(0);
    await startApp({
      botFactory: (difficulty, handlers) => {
        requested.push(difficulty);
        return instant(difficulty, handlers);
      },
    });
    const human = await connect();

    const { updated, opening, humanId, botId } = await startBotMatch(human, {
      difficulty: "hard",
    });

    expect(requested).toEqual(["hard"]);
    expect(botId).toBe("bot:hard");
    expect(updated.players).toEqual([humanId, "bot:hard"]);
    expect(opening.updates[0]).toEqual({
      type: "match_start",
      players: [humanId, "bot:hard"],
      maxRounds: 3,
    });
  });

  it.each([
    ["no payload", undefined],
    ["unknown difficulty", { difficulty: "impossible" }],
    ["empty difficulty", { difficulty: "" }],
    ["non-string difficulty", { difficulty: 42 }],
  ])("rejects %s with an exception and leaves the player unseated", async (_label, payload) => {
    await startApp();
    const human = await connect();

    const error = await human.send<{ message: string; issues: unknown[] }>(
      "lobby:play_bot",
      payload,
      "exception",
    );

    expect(error.message).toBe("Validation failed");
    expect(error.issues.length).toBeGreaterThan(0);
    await settle(20);
    expect(human.eventsSince(0)).toEqual(["exception"]);

    // Player is still unseated and can start a valid bot match
    await expect(startBotMatch(human, { difficulty: "easy" })).resolves.toMatchObject({
      botId: "bot:easy",
    });
  });

  it("refuses seated players in both directions (PvP <-> bot, and across tabs of the same user)", async () => {
    await startApp();

    const pvpPlayer = await connect();
    await pvpPlayer.send("lobby:create_room", { roomId: "pvp-room" }, "lobby:room_updated");
    const pvpMark = pvpPlayer.received.length;
    await expect(
      pvpPlayer.send<LobbyErrorPayload>("lobby:play_bot", {}, "lobby:error"),
    ).resolves.toEqual({ message: "You are already in a room" });
    await settle(20);
    expect(pvpPlayer.eventsSince(pvpMark)).toEqual(["lobby:error"]);

    const userId = randomUUID();
    const tab1 = await connect(userId);
    const tab2 = await connect(userId);
    await startBotMatch(tab1, { difficulty: "normal" });

    const tab1Mark = tab1.received.length;
    await expect(
      tab1.send<LobbyErrorPayload>("lobby:play_bot", {}, "lobby:error"),
    ).resolves.toEqual({ message: "You are already in a room" });
    await expect(
      tab1.send<LobbyErrorPayload>("lobby:create_room", { roomId: "other" }, "lobby:error"),
    ).resolves.toEqual({ message: "You are already in a room" });
    await expect(
      tab1.send<LobbyErrorPayload>("lobby:join_room", { roomId: "pvp-room" }, "lobby:error"),
    ).resolves.toEqual({ message: "You are already in a room" });
    await expect(
      tab2.send<LobbyErrorPayload>("lobby:play_bot", {}, "lobby:error"),
    ).resolves.toEqual({ message: "You are already in a room" });

    await settle(20);
    expect(tab1.eventsSince(tab1Mark)).toEqual(["lobby:error", "lobby:error", "lobby:error"]);
    expect(tab2.eventsSince(0)).toEqual(["lobby:error"]);
  });

  it("rejects third-party lobby:join_room on a bot room without disturbing the human player", async () => {
    await startApp();
    const human = await connect();
    const outsider = await connect();
    const { roomId } = await startBotMatch(human, { difficulty: "normal" });
    const mark = human.received.length;

    await expect(
      outsider.send<LobbyErrorPayload>("lobby:join_room", { roomId }, "lobby:error"),
    ).resolves.toEqual({ message: "Room is full" });

    await settle(30);
    expect(human.eventsSince(mark)).toEqual([]);
  });

  it("emits lobby:error and closes the room if BOT_FACTORY throws during startMatch", async () => {
    let calls = 0;
    const instant = instantBotFactory(0);
    await startApp({
      botFactory: (difficulty, handlers) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("bot factory failure");
        }
        return instant(difficulty, handlers);
      },
    });
    const human = await connect();

    const createdPromise = human.next<LobbyRoomPayload>("lobby:room_created");
    const errorPromise = human.next<LobbyErrorPayload>("lobby:error");
    human.emit("lobby:play_bot", { difficulty: "normal" });

    const [{ roomId }, error] = await Promise.all([createdPromise, errorPromise]);
    expect(error).toEqual({ message: "Failed to start match" });
    await settle(30);
    expect(human.eventsSince(0)).toEqual([
      "lobby:room_created",
      "lobby:room_updated",
      "lobby:error",
    ]);

    await expectRoomClosed(roomId, human);
  });
});

describe("bot match gameplay", () => {
  it("an overdue bot shot becomes one timeout and leaves the human free to play", async () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(0);
    await startApp({
      dealerFactory: scripted([sixLive], 1),
      botFactory: instantBotFactory(() => {
        // The bot's callback runs first, but the turn has already expired.
        time.mockReturnValue(10_001);
        return 0;
      }),
    });
    const human = await connect();
    const { mark, matchId, humanId, botId } = await startBotMatch(human, { difficulty: "hard" });

    const timeout = await human.waitFor(() => gameUpdatesSince(human, mark)[1], "the bot timeout");
    expect(timeout).toMatchObject({
      timedOut: true,
      turn: 2,
      updates: [
        { type: "shot_outcome", shooterId: botId, targetId: botId, shell: "live" },
        { type: "turn_start", playerId: humanId },
      ],
    });
    const next = await shoot(human, matchId, "opponent");
    expect(next.updates[0]).toMatchObject({ type: "shot_outcome", shooterId: humanId });
  });

  it("plays a full best-of-3 match to match_end, disposes the bot, and closes the room", async () => {
    // Hard bot always shoots opponent on live shells. Alternating openers across 3 rounds:
    // R1 (bot opens) -> bot wins (1-0); R2 (human opens) -> human wins (1-1); R3 (bot opens) -> bot wins (2-1).
    const disposeSpy = vi.spyOn(BotSession.prototype, "dispose");
    await startApp({ dealerFactory: scripted([sixLive], 1) });
    const human = await connect();
    const { mark, roomId, humanId, botId, matchId } = await startBotMatch(human, {
      difficulty: "hard",
    });

    const waitForTurnOrEnd = (afterBatchCount: number) =>
      human.waitFor(() => {
        const batches = gameUpdatesSince(human, mark);
        if (batches.length <= afterBatchCount) {
          return undefined;
        }
        const last = batches.at(-1)!;
        const tail = last.updates.at(-1);
        if (
          tail?.type === "match_end" ||
          (tail?.type === "turn_start" && tail.playerId === humanId)
        ) {
          return { batches, last };
        }
        return undefined;
      }, "human turn or match_end");

    // Drive human shots whenever the bot passes the turn until match_end
    let seen = 1;
    let turns = 0;
    let finalBatch: GameUpdatesPayload;
    while (true) {
      expect(++turns).toBeLessThan(30);
      const { batches, last } = await waitForTurnOrEnd(seen);
      seen = batches.length;
      if (last.updates.at(-1)?.type === "match_end") {
        finalBatch = last;
        break;
      }
      human.emit("game:shoot", { matchId, target: "opponent", turn: lastTurn(human) });
    }

    expect(gameUpdatesSchema.safeParse(finalBatch).success).toBe(true);
    expectNoPrivateEngineFields(finalBatch);
    expect(finalBatch.matchId).toBe(matchId);
    expect(finalBatch.updates.at(-1)).toEqual({
      type: "match_end",
      result: {
        kind: "completed",
        winnerId: botId,
        roundWins: { [humanId]: 1, [botId]: 2 },
      },
    });
    expect(disposeSpy).toHaveBeenCalledOnce();

    // Room is closed: shooting fails, old roomId is gone, and human can play again
    const shotError = await shotRefused(human, { matchId, target: "opponent" });
    expect(gameErrorSchema.safeParse(shotError).success).toBe(true);
    expect(shotError).toEqual(gameError("ACTOR_NOT_IN_MATCH"));

    await expectRoomClosed(roomId, human);
  });

  it("handles a lethal human shot transitioning to round 2 with the bot automatically opening", async () => {
    // Round 1 (human opens): H, B, H, B, H -> human wins R1 -> R2 starts with turn_start(botId)
    await startApp({ dealerFactory: scripted([sixLive], 0) });
    const human = await connect();
    const { mark, humanId, botId, matchId } = await startBotMatch(human, {
      difficulty: "hard",
    });

    // First two exchanges: H -> B -> H -> B (both players down to 1 HP)
    for (let exchange = 0; exchange < 2; exchange += 1) {
      const before = gameUpdatesSince(human, mark).length;
      human.emit("game:shoot", { matchId, target: "opponent", turn: lastTurn(human) });
      await human.waitFor(
        () => gameUpdatesSince(human, mark).length >= before + 2,
        `exchange ${exchange + 1} updates`,
      );
    }

    // Lethal 5th shot ends R1 and starts R2 with bot opening; bot must fire R2 shot automatically
    const beforeLethal = gameUpdatesSince(human, mark).length;
    human.emit("game:shoot", { matchId, target: "opponent", turn: lastTurn(human) });

    const batches = await human.waitFor(() => {
      const list = gameUpdatesSince(human, mark);
      return list.length >= beforeLethal + 2 ? list : undefined;
    }, "round transition and bot opening shot");

    expect(batches[beforeLethal].updates).toEqual([
      { type: "shot_outcome", shooterId: humanId, targetId: botId, shell: "live", targetHp: 0 },
      { type: "round_end", winnerId: humanId },
      { type: "round_start", round: 2, hp: { [humanId]: 3, [botId]: 3 } },
      { type: "loadout_announcement", shellCounts: { live: 6, blank: 0 } },
      { type: "turn_start", playerId: botId },
    ]);

    expect(batches[beforeLethal + 1].updates).toEqual([
      { type: "shot_outcome", shooterId: botId, targetId: humanId, shell: "live", targetHp: 2 },
      { type: "turn_start", playerId: humanId },
    ]);
  });

  it("chains consecutive bot self-blank turns until the bot shoots the human", async () => {
    // Normal bot shoots self while live < blank:
    // 1L/3B -> self (blank, keeps turn); 1L/2B -> self (blank, keeps turn); 1L/1B -> opponent (live, passes turn).
    await startApp({ dealerFactory: scripted([["blank", "blank", "live", "blank"]], 1) });
    const human = await connect();
    const { mark, humanId, botId } = await startBotMatch(human, { difficulty: "normal" });

    const batches = await human.waitFor(() => {
      const list = gameUpdatesSince(human, mark);
      return list.length >= 4 ? list : undefined;
    }, "3 chained bot shots after opening");

    expect(batches[1].updates).toEqual([
      { type: "shot_outcome", shooterId: botId, targetId: botId, shell: "blank", targetHp: 3 },
      { type: "turn_start", playerId: botId },
    ]);
    expect(batches[2].updates).toEqual([
      { type: "shot_outcome", shooterId: botId, targetId: botId, shell: "blank", targetHp: 3 },
      { type: "turn_start", playerId: botId },
    ]);
    expect(batches[3].updates).toEqual([
      { type: "shot_outcome", shooterId: botId, targetId: humanId, shell: "live", targetHp: 2 },
      { type: "turn_start", playerId: humanId },
    ]);

    // Turn is now human's; bot must not shoot again
    await settle(40);
    expect(gameUpdatesSince(human, mark)).toHaveLength(4);
  });

  it("rejects human shots with NOT_YOUR_TURN during the bot's thinking delay without disturbing the bot's shot", async () => {
    const { factory, onShoot } = spyingBotFactory(120);
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      botFactory: factory,
    });
    const human = await connect();
    const { mark, humanId, botId, matchId } = await startBotMatch(human, { difficulty: "hard" });

    const error = await shotRefused(human, { matchId, target: "opponent" });
    expect(error).toEqual(gameError("NOT_YOUR_TURN"));

    const botBatch = await human.waitFor(
      () => gameUpdatesSince(human, mark)[1],
      "bot shot after refused human shot",
    );
    expect(botBatch).toEqual(
      runningBatch(matchId, [
        { type: "shot_outcome", shooterId: botId, targetId: humanId, shell: "live", targetHp: 2 },
        { type: "turn_start", playerId: humanId },
      ]),
    );
    expect(onShoot).toHaveBeenCalledExactlyOnceWith("opponent");
  });

  it("runs concurrent bot matches for two users with the same difficulty in full isolation", async () => {
    await startApp({ dealerFactory: scripted([sixLive], 0) });
    const alice = await connect();
    const bob = await connect();

    const aliceMatch = await startBotMatch(alice, { difficulty: "hard" });
    const bobMatch = await startBotMatch(bob, { difficulty: "hard" });

    expect(aliceMatch.botId).toBe("bot:hard");
    expect(bobMatch.botId).toBe("bot:hard");
    expect(aliceMatch.roomId).not.toBe(bobMatch.roomId);
    expect(aliceMatch.matchId).not.toBe(bobMatch.matchId);

    const bobMark = bob.received.length;
    const aliceBefore = gameUpdatesSince(alice, aliceMatch.mark).length;
    alice.emit("game:shoot", { matchId: aliceMatch.matchId, target: "opponent", turn: lastTurn(alice) });

    await alice.waitFor(
      () => gameUpdatesSince(alice, aliceMatch.mark).length >= aliceBefore + 2,
      "alice shot and bot counter-shot",
    );
    await settle(30);
    expect(bob.eventsSince(bobMark)).toEqual([]);

    // Alice leaving her match does not disturb Bob's bot match
    await alice.send("lobby:leave_room", { roomId: aliceMatch.roomId }, "lobby:room_left");
    const aliceMarkAfterLeave = alice.received.length;

    const bobBefore = gameUpdatesSince(bob, bobMatch.mark).length;
    bob.emit("game:shoot", { matchId: bobMatch.matchId, target: "opponent", turn: lastTurn(bob) });
    const bobBatches = await bob.waitFor(() => {
      const list = gameUpdatesSince(bob, bobMatch.mark);
      return list.length >= bobBefore + 2 ? list : undefined;
    }, "bob shot and bot counter-shot");

    expect(bobBatches.at(-2)?.updates[0]).toEqual({
      type: "shot_outcome",
      shooterId: bobMatch.humanId,
      targetId: "bot:hard",
      shell: "live",
      targetHp: 2,
    });
    expect(bobBatches.at(-1)?.updates[0]).toEqual({
      type: "shot_outcome",
      shooterId: "bot:hard",
      targetId: bobMatch.humanId,
      shell: "live",
      targetHp: 2,
    });
    await settle(30);
    expect(alice.eventsSince(aliceMarkAfterLeave)).toEqual([]);
  });
});

describe("disconnect, reconnect, stand-in, and leave", () => {
  it("pauses the bot timer on human disconnect and resumes it after reconnect with game:snapshot", async () => {
    // First turn uses a 250ms delay so disconnect always lands cleanly; resumed turn fires immediately (0ms)
    let delayCalls = 0;
    const { factory, onShoot } = spyingBotFactory(() => (delayCalls++ === 0 ? 250 : 0));
    const pauseSpy = vi.spyOn(BotSession.prototype, "pause");
    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit");
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      awayBudgetMs: 450,
      botFactory: factory,
    });

    const userId = randomUUID();
    const human = await connect(userId);
    const { humanId, botId, matchId, roomId } = await startBotMatch(human, { difficulty: "hard" });

    human.disconnect();
    await vi.waitFor(() => expect(pauseSpy).toHaveBeenCalledOnce());

    // Wait past the 250ms initial bot delay (still inside the 450ms away budget): bot must stay paused
    await settle(280);
    expect(onShoot).not.toHaveBeenCalled();

    // Reconnect on a new socket: gets snapshot + player_reconnected, then bot resumes and shoots
    const reconnected = await connect(userId);
    const resumed = await waitForResumeAndBotShot(reconnected);

    const expectedSnapshot: RunningMatchSnapshot = {
      status: "running",
      players: [humanId, botId],
      maxRounds: 3,
      startingHp: 3,
      round: 1,
      roundWins: { [humanId]: 0, [botId]: 0 },
      hp: { [humanId]: 3, [botId]: 3 },
      turnId: botId,
      shellCounts: { live: 1, blank: 1 },
    };
    expect(gameSnapshotSchema.safeParse(resumed.snapshot).success).toBe(true);
    expect(resumed.snapshot).toEqual({
      matchId,
      roomId,
      snapshot: expectedSnapshot,
      // The human is back, so the clock already runs again; still the opening turn
      turnRemainingMs: expect.any(Number),
      turn: 1,
    });
    expect(Object.keys(resumed.snapshot.snapshot).sort()).toEqual(
      Object.keys(runningMatchSnapshotSchema.shape).sort(),
    );
    expectNoPrivateEngineFields(resumed.snapshot);

    expect(gamePlayerReconnectedSchema.safeParse(resumed.playerBack).success).toBe(true);
    expect(resumed.playerBack).toEqual({ matchId, userId: humanId, turnRemainingMs: expect.any(Number) });

    expect(resumed.botShot).toEqual(
      runningBatch(matchId, [
        { type: "shot_outcome", shooterId: botId, targetId: humanId, shell: "live", targetHp: 2 },
        { type: "turn_start", playerId: humanId },
      ]),
    );
    expect(onShoot).toHaveBeenCalledExactlyOnceWith("opponent");
    expect(reconnected.eventsSince(0)).toEqual([
      "game:snapshot",
      "game:player_reconnected",
      "game:updates",
    ]);

    // The away budget would have run out by now: the resumed match is not forfeited
    await settle(200);
    expect(forfeitSpy).not.toHaveBeenCalled();
  });

  it("a bot that fails to resume on reconnect ends the match where the returning human hears it", async () => {
    // The opening turn's delay lets the drop land first; the resumed turn's delay is invalid,
    // so BotSession.resume() fails
    let delayCalls = 0;
    const { factory } = spyingBotFactory(() => (delayCalls++ === 0 ? 250 : Number.NaN));
    const pauseSpy = vi.spyOn(BotSession.prototype, "pause");
    await startApp({ dealerFactory: scripted([["live", "blank"]], 1), botFactory: factory });

    const userId = randomUUID();
    const human = await connect(userId);
    const { roomId, matchId } = await startBotMatch(human, { difficulty: "hard" });
    human.disconnect();
    await vi.waitFor(() => expect(pauseSpy).toHaveBeenCalledOnce());

    const reconnected = await connect(userId);
    const terminated = await reconnected.waitFor(
      () => gameUpdatesSince(reconnected)[0],
      "the server_error termination",
    );

    expect(terminated).toEqual(terminatedBatch(matchId));
    expect(reconnected.eventsSince(0), "seated first, then the end").toEqual([
      "game:snapshot",
      "game:player_reconnected",
      "game:updates",
    ]);
    await expectRoomClosed(roomId);
  });

  it("hands the bot match over to a stand-in tab seamlessly when the seated socket drops", async () => {
    await startApp({
      dealerFactory: scripted([["blank", "live", "blank"]], 0),
      botFactory: instantBotFactory(250),
    });

    const userId = randomUUID();
    const tab1 = await connect(userId);
    const { humanId, botId, matchId } = await startBotMatch(tab1, { difficulty: "hard" });

    // Open a stand-in tab while tab1 holds the seat
    const standIn = await connect(userId);
    await settle(20);

    // Human shoots opponent with a blank -> passes turn to bot (250ms delay)
    await shoot(tab1, matchId, "opponent");
    // Drop tab1 before the bot fires; standIn takes over immediately
    tab1.disconnect();

    const takeover = await waitForResumeAndBotShot(standIn);
    expect(takeover.snapshot.snapshot).toMatchObject({
      status: "running",
      turnId: botId,
      hp: { [humanId]: 3, [botId]: 3 },
      shellCounts: { live: 1, blank: 1 },
    });
    expect(takeover.playerBack).toEqual({ matchId, userId: humanId, turnRemainingMs: expect.any(Number) });
    expect(takeover.botShot).toEqual(
      runningBatch(matchId, [
        { type: "shot_outcome", shooterId: botId, targetId: humanId, shell: "live", targetHp: 2 },
        { type: "turn_start", playerId: humanId },
      ]),
    );

    // Stand-in now owns the seat and can continue shooting
    const followUp = await shoot(standIn, matchId, "self");
    expect(followUp.updates[0]).toEqual({
      type: "shot_outcome",
      shooterId: humanId,
      targetId: humanId,
      shell: "blank",
      targetHp: 2,
    });
  });

  it("forfeits and disposes the bot when the human stays disconnected past their away budget", async () => {
    const { factory, onShoot } = spyingBotFactory(250);
    const disposeSpy = vi.spyOn(BotSession.prototype, "dispose");
    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit");
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      awayBudgetMs: 100,
      botFactory: factory,
    });

    const userId = randomUUID();
    const human = await connect(userId);
    const { roomId, humanId } = await startBotMatch(human, { difficulty: "hard" });

    human.disconnect();
    await vi.waitFor(() => expect(forfeitSpy).toHaveBeenCalledExactlyOnceWith(humanId));
    expect(disposeSpy).toHaveBeenCalledOnce();

    // Wait past the original 250ms bot delay to prove the disposed bot never fires
    await settle(170);
    expect(onShoot).not.toHaveBeenCalled();

    // Room is gone and a late reconnection receives nothing and can start fresh
    await expectRoomClosed(roomId);
    const late = await connect(userId);
    await settle(30);
    expect(late.eventsSince(0)).toEqual([]);
    await expect(startBotMatch(late, { difficulty: "normal" })).resolves.toBeDefined();
  });

  it("forfeits cleanly on lobby:leave_room, cancels any pending bot timer, and closes the room", async () => {
    const { factory, onShoot } = spyingBotFactory(200);
    const disposeSpy = vi.spyOn(BotSession.prototype, "dispose");
    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit");
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      botFactory: factory,
    });

    const human = await connect();
    const { roomId, humanId } = await startBotMatch(human, { difficulty: "hard" });
    const mark = human.received.length;

    const left = await human.send<LobbyRoomPayload>(
      "lobby:leave_room",
      { roomId },
      "lobby:room_left",
    );
    expect(left).toEqual({ roomId });
    expect(forfeitSpy).toHaveBeenCalledExactlyOnceWith(humanId);
    expect(disposeSpy).toHaveBeenCalledOnce();

    // Wait past the bot's 200ms timer to prove it was cancelled
    await settle(230);
    expect(onShoot).not.toHaveBeenCalled();
    expect(human.eventsSince(mark)).toEqual(["lobby:room_left"]);

    await expectRoomClosed(roomId, human);
  });
});

describe("error handling and shutdown", () => {
  it("aborts with server_error and closes the room when the bot throws in its timer callback", async () => {
    let calls = 0;
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      botFactory: (difficulty, handlers) => {
        calls += 1;
        const bot = new Bot(difficulty);
        if (calls === 1) {
          vi.spyOn(bot, "chooseTarget").mockImplementation(() => {
            throw new Error("bot decision boom");
          });
        }
        return new BotSession(bot, handlers, () => 0);
      },
    });

    const human = await connect();
    const { mark, roomId, matchId } = await startBotMatch(human, { difficulty: "normal" });

    const terminated = await human.waitFor(
      () => gameUpdatesSince(human, mark)[1],
      "server_error termination batch",
    );

    expect(gameUpdatesSchema.safeParse(terminated).success).toBe(true);
    expect(terminated).toEqual(terminatedBatch(matchId));

    await expectRoomClosed(roomId, human);
  });

  it("aborts with server_error if BOT_FACTORY returns a bot whose id is not in the match roster", async () => {
    await startApp({
      botFactory: (_difficulty, handlers) =>
        new BotSession(new Bot("easy"), handlers, () => 0),
    });

    const human = await connect();
    const { mark, roomId, matchId } = await startBotMatch(human, { difficulty: "hard" });

    const terminated = await human.waitFor(
      () => gameUpdatesSince(human, mark)[1],
      "server_error termination batch for mismatched botId",
    );

    expect(terminated).toEqual(terminatedBatch(matchId));

    await expectRoomClosed(roomId);
  });

  it("aborts with server_error when the engine rejects a bot shot", async () => {
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      botFactory: instantBotFactory(20),
    });

    vi.spyOn(GameEngine.prototype, "shoot").mockReturnValueOnce({
      ok: false,
      error: "not_your_turn",
    });

    const human = await connect();
    const { mark, roomId, matchId } = await startBotMatch(human, { difficulty: "hard" });

    const terminated = await human.waitFor(
      () => gameUpdatesSince(human, mark)[1],
      "server_error termination batch for rejected bot shot",
    );

    expect(terminated).toEqual(terminatedBatch(matchId));

    await expectRoomClosed(roomId);
  });

  it("disposes active bot sessions on onModuleDestroy without arming post-destroy away timers", async () => {
    const { factory, onShoot } = spyingBotFactory(120);
    const disposeSpy = vi.spyOn(BotSession.prototype, "dispose");
    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit");

    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      awayBudgetMs: 80,
      botFactory: factory,
    });

    const human = await connect();
    await startBotMatch(human, { difficulty: "hard" });
    expect(disposeSpy).not.toHaveBeenCalled();

    // Shutting down triggers onModuleDestroy() before Socket.IO drops open connections
    await closeApp();
    expect(disposeSpy).toHaveBeenCalledOnce();

    // Wait past both the 80ms away budget and the 120ms bot delay:
    // neither a bot shot nor a post-destroy away forfeit may fire
    await settle(160);
    expect(onShoot).not.toHaveBeenCalled();
    expect(forfeitSpy).not.toHaveBeenCalled();
  });
});

describe("game events (GAME_EVENTS)", () => {
  it("a bot match played to the end: the human and the bot in players, every batch the human got", async () => {
    await startApp({ dealerFactory: scripted([sixLive], 1) });
    const log = GameEventLog.of(app!);
    const human = await connect();
    const { mark, roomId, humanId, botId, matchId } = await startBotMatch(human, { difficulty: "hard" });

    // Shoots whenever the bot hands the turn back, until the match ends
    let seen = 1;
    for (let turns = 0; ; turns++) {
      expect(turns).toBeLessThan(30);
      const last = await human.waitFor(() => {
        const batches = gameUpdatesSince(human, mark);
        const tail = batches.at(-1)?.updates.at(-1);
        const ready =
          batches.length > seen &&
          (tail?.type === "match_end" || (tail?.type === "turn_start" && tail.playerId === humanId));
        return ready ? batches.at(-1) : undefined;
      }, "the human's turn or match_end");
      seen = gameUpdatesSince(human, mark).length;
      if (last.updates.at(-1)?.type === "match_end") {
        break;
      }
      human.emit("game:shoot", { matchId, target: "opponent", turn: lastTurn(human) });
    }

    const { started, batches, ended } = await expectLifecycle(log, matchId);
    expect(started.match).toEqual({ matchId, roomId, players: [humanId, botId], startedAt: expect.any(Date) });
    expect(started.match.players.map(isBotPlayer)).toEqual([false, true]);
    expect(started.match.players.map((id) => getBotDifficulty(id))).toEqual([null, "hard"]);
    expect(ended.result).toEqual({
      kind: "completed",
      winnerId: botId,
      roundWins: { [humanId]: 1, [botId]: 2 },
    });
    expect(receivedBatches(human, matchId)).toEqual(publishedBatches(batches));
  });

  it("the bot failing mid-match: the terminating batch, then matchEnded with server_error", async () => {
    await startApp({
      dealerFactory: scripted([["live", "blank"]], 1),
      botFactory: (difficulty, handlers) => {
        const bot = new Bot(difficulty);
        vi.spyOn(bot, "chooseTarget").mockImplementation(() => {
          throw new Error("bot decision boom");
        });
        return new BotSession(bot, handlers, () => 0);
      },
    });
    const log = GameEventLog.of(app!);
    const human = await connect();
    const { matchId } = await startBotMatch(human, { difficulty: "normal" });

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result).toEqual({ kind: "terminated", reason: "server_error" });
    expect(batches).toHaveLength(2);
    await human.waitFor(() => receivedBatches(human, matchId).length === 2, "the terminating batch");
    expect(receivedBatches(human, matchId)).toEqual(publishedBatches(batches));
  });

  it("the bot failing on the opening batch: the match had started, so it ends with server_error", async () => {
    await startApp({
      botFactory: (difficulty, handlers) => {
        const session = new BotSession(new Bot(difficulty), handlers, () => 0);
        vi.spyOn(session, "receive").mockImplementation(() => {
          throw new Error("receive boom");
        });
        return session;
      },
    });
    const log = GameEventLog.of(app!);
    const human = await connect();
    const { matchId } = await startBotMatch(human, { difficulty: "normal" });

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result).toEqual({ kind: "terminated", reason: "server_error" });
    expect(batches).toHaveLength(2);
    await human.waitFor(() => receivedBatches(human, matchId).length === 2, "the terminating batch");
    expect(receivedBatches(human, matchId)).toEqual(publishedBatches(batches));
    expect(human.received.some(({ event }) => event === "lobby:error"), "not a failed start").toBe(false);
  });

  it("BOT_FACTORY failing at the start: no event at all", async () => {
    await startApp({
      botFactory: () => {
        throw new Error("bot factory boom");
      },
    });
    const log = GameEventLog.of(app!);
    const human = await connect();

    await expect(
      human.send<LobbyErrorPayload>("lobby:play_bot", {}, "lobby:error"),
    ).resolves.toEqual({ message: "Failed to start match" });
    await settle();

    expect(log.events).toEqual([]);
  });
});
