import {
	endedMatchSnapshotSchema,
	matchStartSchema,
	runningMatchSnapshotSchema,
	type Shell,
} from "@pointblank/shared";
import { assert, describe, expect, it, vi } from "vitest";
import {
	GameEngine,
	GameEngineError,
	MAX_SEED,
	MAX_SHELLS_LIMIT,
	RandomDealer,
	type Dealer,
	type MatchConfig,
} from "./index";

const A = "a2fd3bcc-3e20-4bc2-8ef7-31481a4c8aa0";
const B = "b9d11453-9c81-439d-bb13-fbd0857dc4c1";
const C = "c7a1e4d2-5b3f-4e8a-9c6d-1f2b3a4c5d6e";
const D = "df0b0793-33ae-4720-bca3-85c015186bee";
const OUTSIDER = "c3e5a0f2-7b1d-4c8e-9f6a-2d4b8e1c7a90";

/** Deals the given loadouts in order. The coin flip picks roster index `starter`. */
function scriptedDealer(loadouts: Shell[][], starter = 0): Dealer
{
	const queue = [...loadouts];
	return {
		roll: () => starter,
		dealLoadout: () =>
		{
			const loadout = queue.shift();
			if (loadout === undefined)
			{
				throw new Error("No loadout left in the script.");
			}
			return loadout;
		},
	};
}

/** Starts a match where A shoots first. Allows one-shell loadouts unless `config` says otherwise. */
function startEngine(loadouts: Shell[][], config: Partial<MatchConfig> = {}): GameEngine
{
	return GameEngine.start([A, B], { minShells: 1, ...config }, scriptedDealer(loadouts)).engine;
}

describe("GameEngine.start", () =>
{
	it("announces the match, first round, loadout and first turn in order", () =>
	{
		const dealer = scriptedDealer([["live", "blank", "blank"]], 1);
		const { updates } = GameEngine.start([A, B], { startingHp: 5, maxRounds: 5 }, dealer);

		expect(updates).toEqual([
			{ type: "match_start", players: [A, B], maxRounds: 5 },
			{ type: "round_start", round: 1, hp: { [A]: 5, [B]: 5 } },
			{ type: "loadout_announcement", shellCounts: { live: 1, blank: 2 } },
			{ type: "turn_start", playerId: B },
		]);
	});

	it.each<Partial<MatchConfig>>([
		{ startingHp: 0 },
		{ startingHp: 1.5 },
		{ startingHp: undefined },
		{ maxRounds: 0 },
		{ maxRounds: 1.5 },
		{ maxRounds: 2 },
		{ minShells: 0 },
		{ minShells: 3, maxShells: 2 },
		{ maxShells: MAX_SHELLS_LIMIT + 1 },
		{ minShells: 2 ** 32, maxShells: 2 ** 32 },
		{ maxShells: Infinity },
	])("rejects the invalid config %j", (config) =>
	{
		expect(() => GameEngine.start([A, B], config)).toThrow(GameEngineError);
	});

	it("rejects a roster that names the same player twice", () =>
	{
		expect(() => GameEngine.start([A, A], {}, scriptedDealer([["live", "blank"]]))).toThrow(GameEngineError);
	});

	it.each<{ label: string; config: Partial<MatchConfig>; loadout: Shell[] }>([
		{ label: "below minShells", config: { minShells: 2, maxShells: 4 }, loadout: ["live"] },
		{ label: "above maxShells", config: { minShells: 1, maxShells: 2 }, loadout: ["live", "live", "live"] },
	])("rejects a dealt loadout $label", ({ config, loadout }) =>
	{
		expect(() => GameEngine.start([A, B], config, scriptedDealer([loadout])))
			.toThrow(GameEngineError);
	});

	it.each<{ label: string; loadout: Shell[] }>([
		{ label: "a sparse array", loadout: new Array<Shell>(2) },
		{ label: "an unknown shell value", loadout: ["live", "dud" as Shell] },
	])("rejects a dealt loadout containing $label", ({ loadout }) =>
	{
		expect(() => GameEngine.start([A, B], {}, scriptedDealer([loadout])))
			.toThrow(GameEngineError);
	});

	it("keeps its own copy of the roster", () =>
	{
		const roster: [string, string] = [A, B];
		const engine = GameEngine.start(roster, {}, scriptedDealer([["blank", "blank"]])).engine;
		roster[0] = OUTSIDER;

		expect(engine.shoot(A, "opponent").ok).toBe(true);
	});

	it("keeps its own copy of a dealt loadout", () =>
	{
		const loadout: Shell[] = ["live", "blank"];
		const engine = GameEngine.start([A, B], {}, scriptedDealer([loadout])).engine;
		loadout[0] = "blank";

		expect(engine.shoot(A, "opponent")).toMatchObject({
			ok: true,
			updates: [{ type: "shot_outcome", shell: "live", targetHp: 2 }, { type: "turn_start", playerId: B }],
		});
	});
});

describe("GameEngine.shoot", () =>
{
	it.each([
		{ shell: "blank", target: "self", targetId: A, targetHp: 3, next: [{ type: "turn_start", playerId: A }] },
		{ shell: "blank", target: "opponent", targetId: B, targetHp: 3, next: [{ type: "turn_start", playerId: B }] },
		{ shell: "live", target: "self", targetId: A, targetHp: 2, next: [{ type: "turn_start", playerId: B }] },
		{ shell: "live", target: "opponent", targetId: B, targetHp: 2, next: [{ type: "turn_start", playerId: B }] },
	] as const)("resolves a $shell shot at $target", ({ shell, target, targetId, targetHp, next }) =>
	{
		const engine = startEngine([[shell, "blank"]]);

		expect(engine.shoot(A, target)).toEqual({
			ok: true,
			updates: [{ type: "shot_outcome", shooterId: A, targetId, shell, targetHp }, ...next],
		});
	});

	it("deals a new loadout when the last shell is fired, keeping the turn that shot decided", () =>
	{
		const engine = startEngine([["blank"], ["live", "live"]]);

		expect(engine.shoot(A, "self")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: A, shell: "blank", targetHp: 3 },
				{ type: "loadout_announcement", shellCounts: { live: 2, blank: 0 } },
				{ type: "turn_start", playerId: A },
			],
		});
		expect(engine.snapshot()).toMatchObject({ status: "running", shellCounts: { live: 2, blank: 0 } });
		expect(engine.shoot(A, "opponent")).toMatchObject({
			ok: true,
			updates: [{ type: "shot_outcome", shell: "live", targetHp: 2 }, { type: "turn_start", playerId: B }],
		});
	});

	it("ends the round on a lethal shot and starts the next one with the other starter", () =>
	{
		const engine = startEngine([["live"], ["blank", "live"]], { startingHp: 1 });

		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: A },
				{ type: "round_start", round: 2, hp: { [A]: 1, [B]: 1 } },
				{ type: "loadout_announcement", shellCounts: { live: 1, blank: 1 } },
				{ type: "turn_start", playerId: B },
			],
		});
	});

	it("awards the round to the opponent when a player shoots themself dead", () =>
	{
		const engine = startEngine([["live", "blank"], ["blank"]], { startingHp: 1 });

		expect(engine.shoot(A, "self")).toMatchObject({
			ok: true,
			updates: [
				{ type: "shot_outcome", targetId: A, targetHp: 0 },
				{ type: "round_end", winnerId: B },
				{ type: "round_start", round: 2 },
				{ type: "loadout_announcement" },
				{ type: "turn_start", playerId: B },
			],
		});
	});

	it("gives the next round to the other round starter, not to whoever holds the turn", () =>
	{
		const engine = startEngine([["blank", "live"], ["blank"]], { startingHp: 1 });
		engine.shoot(A, "opponent");

		expect(engine.shoot(B, "opponent")).toMatchObject({
			ok: true,
			updates: [
				{ type: "shot_outcome", targetId: A, targetHp: 0 },
				{ type: "round_end", winnerId: B },
				{ type: "round_start", round: 2 },
				{ type: "loadout_announcement" },
				{ type: "turn_start", playerId: B },
			],
		});
	});

	it("ends a best-of-three match after a 2-0 sweep without dealing a third round", () =>
	{
		const engine = startEngine([["live"], ["live"]], { startingHp: 1 });
		engine.shoot(A, "opponent");

		expect(engine.shoot(B, "self")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: B, targetId: B, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: A },
				{ type: "match_end", result: { kind: "completed", winnerId: A, roundWins: { [A]: 2, [B]: 0 } } },
			],
		});
	});

	it("plays a best-of-three match until a player wins two rounds", () =>
	{
		const engine = startEngine([["live"], ["blank", "live"], ["live"]], { startingHp: 1 });
		engine.shoot(A, "opponent");
		engine.shoot(B, "self");

		expect(engine.shoot(B, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: B, targetId: A, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: B },
				{ type: "round_start", round: 3, hp: { [A]: 1, [B]: 1 } },
				{ type: "loadout_announcement", shellCounts: { live: 1, blank: 0 } },
				{ type: "turn_start", playerId: A },
			],
		});
		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: A },
				{ type: "match_end", result: { kind: "completed", winnerId: A, roundWins: { [A]: 2, [B]: 1 } } },
			],
		});
	});

	it("ends a one-round match after its only round", () =>
	{
		const engine = startEngine([["live", "blank"]], { startingHp: 1, maxRounds: 1 });

		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: A },
				{ type: "match_end", result: { kind: "completed", winnerId: A, roundWins: { [A]: 1, [B]: 0 } } },
			],
		});
		expect(engine.shoot(B, "opponent")).toEqual({ ok: false, error: "match_over" });
		expect(engine.shoot(OUTSIDER, "opponent")).toEqual({ ok: false, error: "match_over" });
		expect(() => engine.terminate("server_error")).toThrow(GameEngineError);
	});

	it("rejects illegal shots in check order without changing anything", () =>
	{
		const engine = startEngine([["live", "blank"]]);

		expect(engine.shoot(OUTSIDER, "opponent")).toEqual({ ok: false, error: "not_in_match" });
		expect(engine.shoot(B, "opponent")).toEqual({ ok: false, error: "not_your_turn" });
		expect(engine.shoot(A, "opponent")).toMatchObject({
			ok: true,
			updates: [{ type: "shot_outcome", shell: "live", targetHp: 2 }, { type: "turn_start", playerId: B }],
		});
	});

	it("changes nothing when dealing the next loadout fails", () =>
	{
		const dealLoadout = vi.fn<Dealer["dealLoadout"]>()
			.mockReturnValueOnce(["live"])
			.mockImplementationOnce(() =>
			{
				throw new Error("Dealer unavailable");
			})
			.mockReturnValueOnce(["blank", "blank"]);
		const engine = GameEngine.start([A, B], { minShells: 1 }, { roll: () => 0, dealLoadout }).engine;

		const before = engine.snapshot();
		expect(() => engine.shoot(A, "opponent")).toThrow("Dealer unavailable");
		expect(engine.snapshot()).toStrictEqual(before);
		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 2 },
				{ type: "loadout_announcement", shellCounts: { live: 0, blank: 2 } },
				{ type: "turn_start", playerId: B },
			],
		});
	});

	it("changes nothing when dealing the next loadout returns invalid shells", () =>
	{
		const engine = startEngine([["live"], new Array<Shell>(2), ["blank", "blank"]]);

		const before = engine.snapshot();
		expect(() => engine.shoot(A, "opponent")).toThrow(GameEngineError);
		expect(engine.snapshot()).toStrictEqual(before);
		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 2 },
				{ type: "loadout_announcement", shellCounts: { live: 0, blank: 2 } },
				{ type: "turn_start", playerId: B },
			],
		});
	});

	it("changes nothing when dealing the next round fails", () =>
	{
		const dealLoadout = vi.fn<Dealer["dealLoadout"]>()
			.mockReturnValueOnce(["live", "blank"])
			.mockImplementationOnce(() =>
			{
				throw new Error("Dealer unavailable");
			})
			.mockReturnValueOnce(["blank", "blank"]);
		const engine = GameEngine.start([A, B], { startingHp: 1 }, { roll: () => 0, dealLoadout }).engine;

		const before = engine.snapshot();
		expect(() => engine.shoot(A, "opponent")).toThrow("Dealer unavailable");
		expect(engine.snapshot()).toStrictEqual(before);
		expect(engine.shoot(A, "opponent")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: A, targetId: B, shell: "live", targetHp: 0 },
				{ type: "round_end", winnerId: A },
				{ type: "round_start", round: 2, hp: { [A]: 1, [B]: 1 } },
				{ type: "loadout_announcement", shellCounts: { live: 0, blank: 2 } },
				{ type: "turn_start", playerId: B },
			],
		});
	});
});

describe("GameEngine.forfeit", () =>
{
	it("awards the match to the opponent with current roundWins and rejects later calls", () =>
	{
		const engine = startEngine([["live"], ["blank", "live"]], { startingHp: 1 });
		engine.shoot(A, "opponent");
		expect(engine.forfeit(A)).toEqual([
			{ type: "match_end", result: { kind: "forfeit", winnerId: B, roundWins: { [A]: 1, [B]: 0 } } },
		]);
		expect(engine.shoot(B, "opponent")).toEqual({ ok: false, error: "match_over" });
		expect(() => engine.forfeit(B)).toThrow(GameEngineError);
		expect(() => engine.terminate("server_error")).toThrow(GameEngineError);
	});

	it("awards the match to the first player when the second player forfeits", () =>
	{
		const engine = startEngine([["live", "blank"]]);
		expect(engine.forfeit(B)).toEqual([
			{ type: "match_end", result: { kind: "forfeit", winnerId: A, roundWins: { [A]: 0, [B]: 0 } } },
		]);
	});

	it("throws and leaves state unchanged when a non-roster player forfeits", () =>
	{
		const engine = startEngine([["live", "blank"]]);
		const before = engine.snapshot();
		expect(() => engine.forfeit(OUTSIDER)).toThrow(GameEngineError);
		expect(engine.snapshot()).toStrictEqual(before);
		expect(engine.shoot(A, "opponent").ok).toBe(true);
	});

	it("throws when forfeiting an already-completed match", () =>
	{
		const engine = startEngine([["live"]], { startingHp: 1, maxRounds: 1 });
		engine.shoot(A, "opponent");
		expect(() => engine.forfeit(B)).toThrow(GameEngineError);
	});

	it("throws when forfeiting an already-terminated match", () =>
	{
		const engine = startEngine([["live", "blank"]]);
		engine.terminate("server_error");
		expect(() => engine.forfeit(A)).toThrow(GameEngineError);
	});
});

describe("GameEngine.terminate", () =>
{
	it("ends the match without a winner and rejects later calls", () =>
	{
		const engine = startEngine([["live", "blank"]]);

		expect(engine.terminate("server_error")).toEqual([
			{ type: "match_end", result: { kind: "terminated", reason: "server_error" } },
		]);
		expect(engine.shoot(A, "opponent")).toEqual({ ok: false, error: "match_over" });
		expect(() => engine.terminate("server_error")).toThrow(GameEngineError);
	});
});

describe("GameEngine.snapshot", () =>
{
	it("tracks public state including remaining shell counts as shots are fired and rounds advance", () =>
	{
		const engine = startEngine([["live", "blank", "live"], ["blank", "live"]], { startingHp: 2 });
		const opening = {
			status: "running",
			players: [A, B],
			maxRounds: 3,
			startingHp: 2,
			round: 1,
			roundWins: { [A]: 0, [B]: 0 },
			hp: { [A]: 2, [B]: 2 },
			turnId: A,
			shellCounts: { live: 2, blank: 1 },
		};
		expect(engine.snapshot()).toStrictEqual(opening);

		engine.shoot(A, "opponent");
		expect(engine.snapshot()).toStrictEqual({
			...opening,
			hp: { [A]: 2, [B]: 1 },
			turnId: B,
			shellCounts: { live: 1, blank: 1 },
		});

		engine.shoot(B, "self");
		expect(engine.snapshot()).toStrictEqual({
			...opening,
			hp: { [A]: 2, [B]: 1 },
			turnId: B,
			shellCounts: { live: 1, blank: 0 },
		});

		engine.shoot(B, "self");
		expect(engine.snapshot()).toStrictEqual({
			...opening,
			round: 2,
			roundWins: { [A]: 1, [B]: 0 },
			turnId: B,
			shellCounts: { live: 1, blank: 1 },
		});
	});

	it("returns a detached copy while running", () =>
	{
		const engine = startEngine([["live", "blank"]]);
		const opening = engine.snapshot();
		const copy = engine.snapshot();
		assert(copy.status === "running");

		// Object.assign bypasses readonly to simulate a caller mutating the returned snapshot.
		Object.assign(copy.players, { 0: OUTSIDER });
		Object.assign(copy.hp, { [A]: 99 });
		Object.assign(copy.roundWins, { [B]: 99 });
		Object.assign(copy.shellCounts, { live: 99 });
		expect(engine.snapshot()).toStrictEqual(opening);
	});

	it("keeps the completed result independent of updates and snapshots", () =>
	{
		const engine = startEngine([["live"]], { startingHp: 1, maxRounds: 1 });
		const shot = engine.shoot(A, "opponent");
		assert(shot.ok);
		const end = shot.updates.at(-1);
		assert(end?.type === "match_end" && end.result.kind === "completed");

		Object.assign(end.result.roundWins, { [A]: 99 });

		const expected = {
			status: "ended",
			players: [A, B],
			maxRounds: 1,
			result: { kind: "completed", winnerId: A, roundWins: { [A]: 1, [B]: 0 } },
		};
		const snapshot = engine.snapshot();
		expect(snapshot).toStrictEqual(expected);
		assert(snapshot.status === "ended" && snapshot.result.kind === "completed");

		Object.assign(snapshot.players, { 0: OUTSIDER });
		Object.assign(snapshot.result, { winnerId: B });
		Object.assign(snapshot.result.roundWins, { [B]: 99 });
		expect(engine.snapshot()).toStrictEqual(expected);
	});

	it("keeps the forfeit result independent of updates and snapshots", () =>
	{
		const engine = startEngine([["live"], ["blank", "live"]], { startingHp: 1 });
		engine.shoot(A, "opponent");
		const [end] = engine.forfeit(A);
		assert(end.result.kind === "forfeit");

		Object.assign(end.result, { winnerId: A });
		Object.assign(end.result.roundWins, { [A]: 99 });

		const expected = {
			status: "ended",
			players: [A, B],
			maxRounds: 3,
			result: { kind: "forfeit", winnerId: B, roundWins: { [A]: 1, [B]: 0 } },
		};
		const snapshot = engine.snapshot();
		expect(snapshot).toStrictEqual(expected);
		assert(snapshot.status === "ended" && snapshot.result.kind === "forfeit");

		Object.assign(snapshot.players, { 0: OUTSIDER });
		Object.assign(snapshot.result, { winnerId: A });
		Object.assign(snapshot.result.roundWins, { [B]: 99 });
		expect(engine.snapshot()).toStrictEqual(expected);
	});

	it("keeps the termination result independent of updates and snapshots", () =>
	{
		const engine = startEngine([["blank"]]);
		const [end] = engine.terminate("server_error");
		assert(end.result.kind === "terminated");

		Object.assign(end.result, { reason: "mutated" });

		const expected = {
			status: "ended",
			players: [A, B],
			maxRounds: 3,
			result: { kind: "terminated", reason: "server_error" },
		};
		const snapshot = engine.snapshot();
		expect(snapshot).toStrictEqual(expected);
		assert(snapshot.status === "ended" && snapshot.result.kind === "terminated");

		Object.assign(snapshot.players, { 0: OUTSIDER });
		Object.assign(snapshot.result, { reason: "mutated" });
		expect(engine.snapshot()).toStrictEqual(expected);
	});
});

describe("seeded replay and private seed", () =>
{
	it("generates a valid seed automatically when none is supplied", () =>
	{
		const { engine, updates } = GameEngine.start([A, B]);

		expect(Number.isInteger(engine.seed)).toBe(true);
		expect(engine.seed).toBeGreaterThanOrEqual(0);
		expect(engine.seed).toBeLessThanOrEqual(MAX_SEED);
		expect(JSON.stringify(updates)).not.toContain("\"seed\"");
		expect(JSON.stringify(engine.snapshot())).not.toContain("\"seed\"");
	});

	it("replays the exact same match from start to finish given the same seed and player actions", () =>
	{
		const seed = 1337;
		const first = GameEngine.start([A, B], {}, new RandomDealer({ seed }));
		const second = GameEngine.start([A, B], {}, new RandomDealer({ seed }));

		expect(first.engine.seed).toBe(seed);
		expect(second.engine.seed).toBe(seed);
		expect(first.updates).toStrictEqual(second.updates);
		expect(first.engine.snapshot()).toStrictEqual(second.engine.snapshot());
		expect(JSON.stringify(first.updates)).not.toContain("\"seed\"");
		expect(JSON.stringify(first.engine.snapshot())).not.toContain("\"seed\"");

		const targets = ["self", "opponent", "opponent", "self", "opponent"] as const;
		let step = 0;
		while (first.engine.snapshot().status === "running")
		{
			const snap = first.engine.snapshot();
			assert(snap.status === "running");
			const target = targets[step % targets.length];
			const r1 = first.engine.shoot(snap.turnId, target);
			const r2 = second.engine.shoot(snap.turnId, target);
			expect(r1).toStrictEqual(r2);
			expect(first.engine.snapshot()).toStrictEqual(second.engine.snapshot());
			step++;
			assert(step < 200, "match should finish within 200 shots");
		}

		expect(first.engine.seed).toBe(seed);
		expect(second.engine.seed).toBe(seed);
		expect(JSON.stringify(first.engine.snapshot())).not.toContain("\"seed\"");
	});

	it("retains seed after forfeit and termination, and exposes null for unseeded dealers", () =>
	{
		const forfeited = GameEngine.start([A, B], {}, new RandomDealer({ seed: 77 })).engine;
		forfeited.forfeit(A);
		expect(forfeited.seed).toBe(77);

		const terminated = GameEngine.start([A, B], {}, new RandomDealer({ seed: -99 })).engine;
		terminated.terminate("server_error");
		expect(terminated.seed).toBe(-99);

		const scripted = startEngine([["live", "blank"]]);
		expect(scripted.seed).toBeNull();
	});
});

describe("shared wire schemas", () =>
{
	it("rejects even maxRounds in shared wire schemas", () =>
	{
		expect(
			matchStartSchema.safeParse({ type: "match_start", players: [A, B], maxRounds: 2 }).success,
		).toBe(false);
		expect(
			runningMatchSnapshotSchema.safeParse({
				status: "running",
				players: [A, B],
				maxRounds: 2,
				startingHp: 3,
				round: 1,
				roundWins: { [A]: 0, [B]: 0 },
				hp: { [A]: 3, [B]: 3 },
				turnId: A,
				shellCounts: { live: 1, blank: 1 },
			}).success,
		).toBe(false);
		expect(
			endedMatchSnapshotSchema.safeParse({
				status: "ended",
				players: [A, B],
				maxRounds: 2,
				result: { kind: "terminated", reason: "server_error" },
			}).success,
		).toBe(false);
	});
});

describe("concurrent matches", () =>
{
	it.each([
		{ roster: "different players", first: C, second: D },
		{ roster: "the same players", first: A, second: B },
	])("keeps matches with $roster independent", ({ first, second }) =>
	{
		const one = startEngine([["live"], ["blank"]], { startingHp: 1 });
		const two = GameEngine.start(
			[first, second],
			{ startingHp: 4, maxRounds: 5 },
			scriptedDealer([["live", "blank", "live"]], 1),
		).engine;

		const twoOpening = two.snapshot();
		expect(one.shoot(A, "opponent").ok).toBe(true);
		expect(two.snapshot()).toStrictEqual(twoOpening);

		const oneRoundTwo = one.snapshot();
		expect(two.shoot(second, "opponent").ok).toBe(true);
		expect(one.snapshot()).toStrictEqual(oneRoundTwo);

		one.terminate("server_error");
		expect(two.snapshot()).toStrictEqual({
			status: "running",
			players: [first, second],
			maxRounds: 5,
			startingHp: 4,
			round: 1,
			roundWins: { [first]: 0, [second]: 0 },
			hp: { [first]: 3, [second]: 4 },
			turnId: first,
			shellCounts: { live: 1, blank: 1 },
		});
		expect(two.shoot(first, "self")).toEqual({
			ok: true,
			updates: [
				{ type: "shot_outcome", shooterId: first, targetId: first, shell: "blank", targetHp: 3 },
				{ type: "turn_start", playerId: first },
			],
		});
	});
});
