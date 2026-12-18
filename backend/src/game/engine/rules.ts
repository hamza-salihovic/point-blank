import type { Shell } from "@pointblank/shared";
import type { Dealer } from "./dealer";
import { GameEngineError } from "./errors";
import type {
	ActionError,
	EndedMatchSnapshot,
	GameUpdate,
	LoadoutAnnouncement,
	MatchConfig,
	MatchEnd,
	MatchResult,
	MatchSnapshot,
	MatchStart,
	PerPlayer,
	PlayerId,
	Roster,
	ShellCounts,
	ShotOutcome,
	ShotTarget,
} from "./types";

/** Per-round state that is replaced whenever a new round begins. */
type RoundState = {
	/** 1-based index of the current round. */
	readonly roundNumber: number;
	/** Player who took the first turn of this round (used to alternate later openers). */
	readonly starterId: PlayerId;
	/** Player who must shoot next. */
	readonly turnId: PlayerId;
	/** Remaining HP per player for this round. */
	readonly hp: PerPlayer<number>;
	/** Hidden firing order of unfired shells; never exposed outside the engine. */
	readonly shells: readonly Shell[];
};

/** Authoritative state of a running match. Never send it to players. */
export type MatchState = {
	readonly status: "running";
	readonly config: MatchConfig;
	readonly roster: Roster;
	readonly roundWins: PerPlayer<number>;
	readonly round: RoundState;
};

/** The engine's internal state: a running match, or the public end state of a finished one. */
export type EngineState = MatchState | EndedMatchSnapshot;

/**
 * Pure transition result: the next state and ordered public updates to emit.
 * Building a transition never mutates the previous state, so a throwing rule or dealer leaves the match unchanged.
 */
type Transition<TState, TUpdates extends readonly GameUpdate[] = readonly GameUpdate[]> = {
	readonly state: TState;
	readonly updates: TUpdates;
};

/** Flips a coin for round 1's opener and deals the opening round. */
export function startMatch(roster: Roster, config: MatchConfig, dealer: Dealer): Transition<MatchState>
{
	const [first, second] = roster;
	const starterId = dealer.roll(2) === 0 ? first : second;
	const round = createRound(config, roster, 1, starterId, dealer);

	const state: MatchState = { status: "running", config, roster, roundWins: { [first]: 0, [second]: 0 }, round };
	const matchStart: MatchStart = { type: "match_start", players: [first, second], maxRounds: config.maxRounds };

	return { state, updates: [matchStart, ...announceRound(round)] };
}

/** Returns why `shooterId` may not shoot right now, or `null` if the shot is legal. */
export function checkShot(state: MatchState, shooterId: PlayerId): ActionError | null
{
	if (!state.roster.includes(shooterId))
	{
		return "not_in_match";
	}
	if (state.round.turnId !== shooterId)
	{
		return "not_your_turn";
	}
	return null;
}

/**
 * Resolves the next shell for a shot that already passed `checkShot`.
 * Live deals 1 HP damage; lethal shots end the round immediately (skipping reload);
 * otherwise an empty chamber reloads mid-round and the turn passes unless firing a blank at self.
 */
export function resolveShot(
	state: MatchState,
	shooterId: PlayerId,
	target: ShotTarget,
	dealer: Dealer,
): Transition<EngineState>
{
	const { round } = state;
	const opponentId = opponentOf(state.roster, shooterId);
	const targetId = target === "self" ? shooterId : opponentId;
	const [shell, ...remaining] = round.shells;
	const damage = shell === "live" ? 1 : 0;
	const targetHp = round.hp[targetId] - damage;
	const shotOutcome: ShotOutcome = { type: "shot_outcome", shooterId, targetId, shell, targetHp };

	if (targetHp === 0)
	{
		const winnerId = opponentOf(state.roster, targetId);
		const roundEnd = endRound(state, winnerId, dealer);
		return { state: roundEnd.state, updates: [shotOutcome, ...roundEnd.updates] };
	}

	const updates: GameUpdate[] = [shotOutcome];
	let shells = remaining;
	if (shells.length === 0)
	{
		shells = dealLoadout(state.config, dealer);
		updates.push(announceLoadout(shells));
	}

	const keepsTurn = shell === "blank" && target === "self";
	const turnId = keepsTurn ? shooterId : opponentId;
	updates.push({ type: "turn_start", playerId: turnId });

	const hp = { ...round.hp, [targetId]: targetHp };
	return { state: { ...state, round: { ...round, turnId, hp, shells } }, updates };
}

/**
 * Awards the round to `winnerId`. Ends the match once a player wins `(maxRounds + 1) / 2` rounds;
 * otherwise immediately starts the next round with the alternating opener (#18).
 */
function endRound(state: MatchState, winnerId: PlayerId, dealer: Dealer): Transition<EngineState>
{
	const wins = state.roundWins[winnerId] + 1;
	const roundWins = { ...state.roundWins, [winnerId]: wins };
	const updates: GameUpdate[] = [{ type: "round_end", winnerId }];

	const winsNeeded = (state.config.maxRounds + 1) / 2;
	if (wins >= winsNeeded)
	{
		const end = finishMatch(state, { kind: "completed", winnerId, roundWins });
		updates.push(...end.updates);
		return { state: end.state, updates };
	}

	const starterId = opponentOf(state.roster, state.round.starterId);
	const round = createRound(state.config, state.roster, state.round.roundNumber + 1, starterId, dealer);
	updates.push(...announceRound(round));
	return { state: { ...state, roundWins, round }, updates };
}

/**
 * Awards the match to the opponent by forfeit while preserving the current `roundWins`.
 *
 * @throws {GameEngineError} If `forfeitingPlayerId` is not in `state.roster`.
 */
export function forfeitMatch(
	state: MatchState,
	forfeitingPlayerId: PlayerId,
): Transition<EndedMatchSnapshot, readonly [MatchEnd]>
{
	if (!state.roster.includes(forfeitingPlayerId))
	{
		throw new GameEngineError("The forfeiting player is not in this match.");
	}
	const winnerId = opponentOf(state.roster, forfeitingPlayerId);
	return finishMatch(state, { kind: "forfeit", winnerId, roundWins: { ...state.roundWins } });
}

/** Transitions a running match to its public `ended` state and emits the final `match_end`. */
export function finishMatch(state: MatchState, result: MatchResult): Transition<EndedMatchSnapshot, readonly [MatchEnd]>
{
	return {
		state: { status: "ended", players: state.roster, maxRounds: state.config.maxRounds, result },
		updates: [{ type: "match_end", result: copyResult(result) }],
	};
}

/**
 * Builds the public view of a match (including remaining `shellCounts` while running).
 * Shell firing order never leaves the engine, and every nested object is copied so
 * mutating the snapshot cannot mutate match state.
 */
export function matchSnapshot(state: EngineState): MatchSnapshot
{
	if (state.status === "ended")
	{
		return {
			status: "ended",
			players: [...state.players],
			maxRounds: state.maxRounds,
			result: copyResult(state.result),
		};
	}
	const { config, round } = state;
	return {
		status: "running",
		players: [...state.roster],
		maxRounds: config.maxRounds,
		startingHp: config.startingHp,
		round: round.roundNumber,
		roundWins: { ...state.roundWins },
		hp: { ...round.hp },
		turnId: round.turnId,
		shellCounts: countShells(round.shells),
	};
}

/** Resets both players to `startingHp`, deals a new loadout, and gives the opening turn to `starterId`. */
function createRound(
	config: MatchConfig,
	roster: Roster,
	roundNumber: number,
	starterId: PlayerId,
	dealer: Dealer,
): RoundState
{
	const [first, second] = roster;
	const hp = { [first]: config.startingHp, [second]: config.startingHp };
	const shells = dealLoadout(config, dealer);
	return { roundNumber, starterId, turnId: starterId, hp, shells };
}

/** Builds the ordered updates that open a round (`round_start`, `loadout_announcement`, `turn_start`). */
function announceRound(round: RoundState): GameUpdate[]
{
	return [
		{ type: "round_start", round: round.roundNumber, hp: { ...round.hp } },
		announceLoadout(round.shells),
		{ type: "turn_start", playerId: round.turnId },
	];
}

/**
 * Asks `dealer` for a loadout, copies it, and validates size and shell values against `config`.
 *
 * @throws {GameEngineError} If the loadout size is outside `[minShells, maxShells]` or contains an invalid shell.
 */
function dealLoadout(config: MatchConfig, dealer: Dealer): Shell[]
{
	const shells = [...dealer.dealLoadout(config.minShells, config.maxShells)];
	if (shells.length < config.minShells || shells.length > config.maxShells)
	{
		throw new GameEngineError("The dealer dealt a loadout outside the configured size.");
	}
	if (!shells.every(isShell))
	{
		throw new GameEngineError("The dealer dealt an invalid shell.");
	}
	return shells;
}

function isShell(value: unknown): value is Shell
{
	return value === "live" || value === "blank";
}

/** Counts live and blank shells in `shells`, returning a fresh object. */
function countShells(shells: readonly Shell[]): ShellCounts
{
	const counts: Record<Shell, number> = { live: 0, blank: 0 };
	for (const shell of shells)
	{
		counts[shell]++;
	}
	return counts;
}

function announceLoadout(shells: readonly Shell[]): LoadoutAnnouncement
{
	return { type: "loadout_announcement", shellCounts: countShells(shells) };
}

/** Copies a result so the engine and caller never share mutable references. */
function copyResult(result: MatchResult): MatchResult
{
	switch (result.kind)
	{
		case "terminated":
			return { kind: "terminated", reason: result.reason };
		case "completed":
			return { kind: "completed", winnerId: result.winnerId, roundWins: { ...result.roundWins } };
		case "forfeit":
			return { kind: "forfeit", winnerId: result.winnerId, roundWins: { ...result.roundWins } };
	}
}

/** Returns the other player in `roster`. Caller must ensure `id` belongs to `roster`. */
function opponentOf(roster: Roster, id: PlayerId): PlayerId
{
	const [first, second] = roster;
	return id === first ? second : first;
}
