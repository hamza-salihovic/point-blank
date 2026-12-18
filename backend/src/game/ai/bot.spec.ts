import {
  BOT_DIFFICULTIES,
  makeBotId,
  type BotDifficulty,
  type GameUpdate,
  type ShellCounts,
} from "@pointblank/shared";
import { describe, expect, it } from "vitest";
import { scriptedDealer } from "../../../test/scripted-dealer";
import { DEFAULT_MATCH_CONFIG, GameEngine, RandomDealer } from "../engine";
import { BOT_PACING, Bot } from "./bot";
import type { Roller } from "./decide-shot";

const HUMAN_ID = "a2fd3bcc-3e20-4bc2-8ef7-31481a4c8aa0";
const OTHER_HUMAN_ID = "b9d11453-9c81-439d-bb13-fbd0857dc4c1";
const BOT_ID = makeBotId("normal");

const MAX_ROLLER: Roller = { roll: (outcomes) => outcomes - 1 };

function fixedRoller(value = 0): Roller {
  return { roll: () => value };
}

describe("Bot", () => {
  it("derives canonical botId and rejects unknown difficulties", () => {
    expect(new Bot("hard").botId).toBe(makeBotId("hard"));
    expect(() => new Bot("bogus" as BotDifficulty)).toThrow(RangeError);
  });

  it("stays in exact sync with GameEngine.snapshot() across a full multi-round match", () => {
    const dealer = scriptedDealer(
      [
        ["blank", "live"], // Round 1: bot self-blank, then lethal opponent live
        ["live"], // Round 2: human wins
        ["blank", "live"], // Round 3: bot wins match
      ],
      1,
    );
    const bot = new Bot("normal", fixedRoller());
    const { engine, updates: startUpdates } = GameEngine.start(
      [HUMAN_ID, bot.botId],
      { startingHp: 1, maxRounds: 3, minShells: 1, maxShells: 2 },
      dealer,
    );
    bot.observe(startUpdates);

    const assertMatchesSnapshot = () => {
      const snap = engine.snapshot();
      expect(bot.status).toBe(snap.status);
      if (snap.status === "running") {
        expect(bot.round).toBe(snap.round);
        expect(bot.hp).toEqual(snap.hp);
        expect(bot.roundWins).toEqual(snap.roundWins);
        expect(bot.shellCounts).toEqual(snap.shellCounts);
        expect(bot.isMyTurn).toBe(snap.turnId === BOT_ID);
      } else {
        expect(bot.isMyTurn).toBe(false);
      }
    };

    assertMatchesSnapshot();

    const turns = [
      [BOT_ID, "self"],
      [BOT_ID, "opponent"],
      [HUMAN_ID, "opponent"],
      [BOT_ID, "self"],
      [BOT_ID, "opponent"],
    ] as const;

    for (const [shooter, target] of turns) {
      const res = engine.shoot(shooter, target);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      bot.observe(res.updates);
      assertMatchesSnapshot();
    }

    expect(bot.status).toBe("ended");
    expect(bot.roundWins).toEqual({ [HUMAN_ID]: 1, [BOT_ID]: 2 });
  });

  it("tracks selfBlankStreak on uncertain self-blanks and resets on certain blanks, opponent shots, and reloads", () => {
    const dealer = scriptedDealer(
      [
        ["blank", "blank", "live", "blank"],
        ["blank", "live"],
      ],
      1,
    );
    const bot = new Bot("gambler", fixedRoller());
    const gamblerId = bot.botId;
    const { engine, updates } = GameEngine.start(
      [HUMAN_ID, gamblerId],
      { startingHp: 3, maxRounds: 3, minShells: 2, maxShells: 4 },
      dealer,
    );
    bot.observe(updates);

    const play = (
      shooter: typeof HUMAN_ID | typeof gamblerId,
      target: "self" | "opponent",
    ) => {
      const res = engine.shoot(shooter, target);
      if (!res.ok) throw new Error(res.error);
      bot.observe(res.updates);
    };

    play(gamblerId, "self"); // 1L/3B -> uncertain self-blank #1
    expect(bot.selfBlankStreak).toBe(1);

    play(gamblerId, "self"); // 1L/2B -> uncertain self-blank #2
    expect(bot.selfBlankStreak).toBe(2);

    play(gamblerId, "opponent"); // 1L/1B -> live shot resets streak
    expect(bot.selfBlankStreak).toBe(0);

    play(HUMAN_ID, "self"); // 0L/1B -> reload keeps streak at 0
    expect(bot.selfBlankStreak).toBe(0);

    // Certain self-blank (live === 0) must not increment streak
    const certainBot = new Bot("gambler", fixedRoller());
    certainBot.observe([
      { type: "match_start", players: [HUMAN_ID, gamblerId], maxRounds: 3 },
      { type: "round_start", round: 1, hp: { [HUMAN_ID]: 3, [gamblerId]: 3 } },
      { type: "loadout_announcement", shellCounts: { live: 0, blank: 2 } },
      { type: "turn_start", playerId: gamblerId },
      {
        type: "shot_outcome",
        shooterId: gamblerId,
        targetId: gamblerId,
        shell: "blank",
        targetHp: 3,
      },
    ]);
    expect(certainBot.selfBlankStreak).toBe(0);
  });

  it("guards match roster membership, shell underflow, and out-of-turn chooseTarget()", () => {
    const bot = new Bot("normal", fixedRoller());
    expect(() => bot.chooseTarget()).toThrow(/not the bot's turn/i);

    expect(() =>
      bot.observe([
        {
          type: "match_start",
          players: [HUMAN_ID, OTHER_HUMAN_ID],
          maxRounds: 3,
        },
      ]),
    ).toThrow(/roster/i);

    const { engine, updates } = GameEngine.start(
      [HUMAN_ID, BOT_ID],
      { minShells: 2, maxShells: 2 },
      scriptedDealer([["live", "blank"]], 0),
    );
    bot.observe(updates);
    expect(() => bot.chooseTarget()).toThrow(/not the bot's turn/i);

    expect(() =>
      bot.observe([
        {
          type: "shot_outcome",
          shooterId: BOT_ID,
          targetId: HUMAN_ID,
          shell: "live",
          targetHp: 2,
        },
        {
          type: "shot_outcome",
          shooterId: HUMAN_ID,
          targetId: BOT_ID,
          shell: "live",
          targetHp: 2,
        },
      ]),
    ).toThrow(/no live shells remaining/i);

    bot.observe(engine.terminate("server_error"));
    expect(bot.status).toBe("ended");
    expect(() => bot.chooseTarget()).toThrow(/not the bot's turn/i);
  });

  it("wires maxRounds, roundWins, and selfBlankStreak into gambler decisions", () => {
    const gamblerId = makeBotId("gambler");
    const decide = (roll: number, updates: GameUpdate[]) => {
      const bot = new Bot("gambler", fixedRoller(roll));
      bot.observe(updates);
      return bot.chooseTarget();
    };
    const opening = (
      maxRounds: number,
      ...roundWinners: string[]
    ): GameUpdate[] => [
      { type: "match_start", players: [HUMAN_ID, gamblerId], maxRounds },
      ...roundWinners.map(
        (winnerId): GameUpdate => ({ type: "round_end", winnerId }),
      ),
      {
        type: "round_start",
        round: roundWinners.length + 1,
        hp: { [HUMAN_ID]: 3, [gamblerId]: 3 },
      },
    ];
    const ownTurn = (live: number, blank: number): GameUpdate[] => [
      { type: "loadout_announcement", shellCounts: { live, blank } },
      { type: "turn_start", playerId: gamblerId },
    ];

    // maxRounds: 2L/2B is 20% at 0-0 of a Bo3, but 0% in a Bo1 decider
    expect(decide(10, [...opening(3), ...ownTurn(2, 2)])).toBe("self");
    expect(decide(10, [...opening(1), ...ownTurn(2, 2)])).toBe("opponent");

    // roundWins: 2L/2B is 35% when leading 1-0, but 5% when facing elimination at 0-1
    expect(decide(25, [...opening(3, gamblerId), ...ownTurn(2, 2)])).toBe(
      "self",
    );
    expect(decide(25, [...opening(3, HUMAN_ID), ...ownTurn(2, 2)])).toBe(
      "opponent",
    );

    // selfBlankStreak: 2L/2B rises from 20% cold to 30% after an uncertain self-blank
    expect(decide(25, [...opening(3), ...ownTurn(2, 2)])).toBe("opponent");
    expect(
      decide(25, [
        ...opening(3),
        ...ownTurn(2, 3),
        {
          type: "shot_outcome",
          shooterId: gamblerId,
          targetId: gamblerId,
          shell: "blank",
          targetHp: 3,
        },
        { type: "turn_start", playerId: gamblerId },
      ]),
    ).toBe("self");
  });

  it.each(BOT_DIFFICULTIES)(
    "completes a full match cleanly for %s",
    (difficulty) => {
      const opponentDifficulty: BotDifficulty =
        difficulty === "normal" ? "hard" : "normal";
      const botA = new Bot(difficulty, new RandomDealer({ seed: 101 }));
      const botB = new Bot(opponentDifficulty, new RandomDealer({ seed: 202 }));

      const { engine, updates } = GameEngine.start(
        [botA.botId, botB.botId],
        DEFAULT_MATCH_CONFIG,
        new RandomDealer({ seed: 303 }),
      );

      botA.observe(updates);
      botB.observe(updates);

      let shots = 0;
      while (botA.status === "running") {
        expect(++shots).toBeLessThan(200);
        const aTurn = botA.isMyTurn;
        const result = engine.shoot(
          aTurn ? botA.botId : botB.botId,
          aTurn ? botA.chooseTarget() : botB.chooseTarget(),
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        botA.observe(result.updates);
        botB.observe(result.updates);
      }

      expect(botA.status).toBe("ended");
      expect(botB.status).toBe("ended");
    },
  );

  describe("thinkingDelayMs", () => {
    const SHOT: GameUpdate = {
      type: "shot_outcome",
      shooterId: HUMAN_ID,
      targetId: BOT_ID,
      shell: "blank",
      targetHp: 3,
    };
    const TURN: GameUpdate = { type: "turn_start", playerId: BOT_ID };
    const LOADOUT: GameUpdate = {
      type: "loadout_announcement",
      shellCounts: { live: 3, blank: 1 },
    };
    const MATCH_START: GameUpdate = {
      type: "match_start",
      players: [HUMAN_ID, BOT_ID],
      maxRounds: 3,
    };
    const ROUND_END: GameUpdate = { type: "round_end", winnerId: BOT_ID };

    function botWithShells(
      difficulty: BotDifficulty,
      shellCounts: ShellCounts,
      roller: Roller,
    ): Bot {
      const bot = new Bot(difficulty, roller);
      bot.observe([
        { type: "match_start", players: [HUMAN_ID, bot.botId], maxRounds: 3 },
        { type: "loadout_announcement", shellCounts },
      ]);
      return bot;
    }

    it("adds reload vs round transition without stacking", () => {
      const minBot = botWithShells("normal", { live: 3, blank: 1 }, fixedRoller(0));
      const maxBot = botWithShells("normal", { live: 3, blank: 1 }, MAX_ROLLER);

      expect(minBot.thinkingDelayMs([SHOT, TURN])).toBe(BOT_PACING.base.min);
      expect(maxBot.thinkingDelayMs([])).toBe(BOT_PACING.base.max);

      expect(minBot.thinkingDelayMs([SHOT, LOADOUT, TURN])).toBe(
        BOT_PACING.base.min + BOT_PACING.reloadTransition.min,
      );
      expect(maxBot.thinkingDelayMs([SHOT, LOADOUT, TURN])).toBe(
        BOT_PACING.base.max + BOT_PACING.reloadTransition.max,
      );

      for (const batch of [
        [MATCH_START, LOADOUT, TURN],
        [SHOT, ROUND_END, LOADOUT, TURN],
      ] as const) {
        expect(minBot.thinkingDelayMs(batch)).toBe(
          BOT_PACING.base.min + BOT_PACING.roundTransition.min,
        );
        expect(maxBot.thinkingDelayMs(batch)).toBe(
          BOT_PACING.base.max + BOT_PACING.roundTransition.max,
        );
      }
    });

    it("applies risky-shot hesitation only for easy, normal, and gambler within the near-50/50 margin", () => {
      for (const difficulty of ["easy", "normal", "gambler"] as const) {
        expect(
          botWithShells(difficulty, { live: 1, blank: 1 }, fixedRoller(0)).thinkingDelayMs([
            TURN,
          ]),
        ).toBe(BOT_PACING.base.min + BOT_PACING.riskyShotHesitation.min);
        expect(
          botWithShells(difficulty, { live: 1, blank: 1 }, MAX_ROLLER).thinkingDelayMs([
            TURN,
          ]),
        ).toBe(BOT_PACING.base.max + BOT_PACING.riskyShotHesitation.max);
      }

      for (const difficulty of ["clueless", "hard"] as const) {
        expect(
          botWithShells(difficulty, { live: 1, blank: 1 }, MAX_ROLLER).thinkingDelayMs([
            TURN,
          ]),
        ).toBe(BOT_PACING.base.max);
      }

      // Inside margin (3/8 = 0.375) vs outside margin (1/3 = 0.333) and certain shells
      expect(
        botWithShells("normal", { live: 3, blank: 5 }, fixedRoller(0)).thinkingDelayMs([
          TURN,
        ]),
      ).toBe(BOT_PACING.base.min + BOT_PACING.riskyShotHesitation.min);
      for (const nonRisky of [
        { live: 1, blank: 2 },
        { live: 2, blank: 0 },
        { live: 0, blank: 2 },
      ]) {
        expect(
          botWithShells("normal", nonRisky, fixedRoller(0)).thinkingDelayMs([TURN]),
        ).toBe(BOT_PACING.base.min);
      }
    });

    it("stacks base + roundTransition + hesitation to the worst-case delay", () => {
      const maxDelay = botWithShells(
        "gambler",
        { live: 2, blank: 2 },
        MAX_ROLLER,
      ).thinkingDelayMs([SHOT, ROUND_END, LOADOUT, TURN]);

      expect(maxDelay).toBe(
        BOT_PACING.base.max +
          BOT_PACING.roundTransition.max +
          BOT_PACING.riskyShotHesitation.max,
      );
    });
  });
});
