import type { MatchResult, PlayerId, RunningMatchSnapshot, ShotOutcome, GameUpdate, MatchSnapshot } from "@pointblank/shared";

export type GameUpdateBatch =
{
    readonly matchId: string;
    readonly updates: readonly GameUpdate[];
};

export type GameState =
{
    roomId: string | null;
    roomPlayers: string[];
    matchId: string | null;
    match: RunningMatchSnapshot | null;
    lastShot: ShotOutcome | null;
    roundWinnerId: PlayerId | null;
    matchEnded: { matchId: string; result: MatchResult } | null;
    error: string | null;
    // The current turn's number, sent back with game:shoot so a click can't land in a later turn
    turn: number | null;
    // Turn deadline in performance.now() time.
    turnEndsAt: number | null;
    // Last batch was a timeout auto-shot.
    timedOut: boolean;
    // endsAt is on performance.now()'s clock: when the opponent's away time runs out
    opponentAway: { userId: PlayerId; endsAt: number } | null;
    pending: boolean;
    awaitingSnapshot: boolean;
    updateLog: readonly GameUpdateBatch[];
    syncRevision: number;
};

export const initialGameState: GameState =
{
    roomId: null,
    roomPlayers: [],
    matchId: null,
    match: null,
    lastShot: null,
    roundWinnerId: null,
    matchEnded: null,
    error: null,
    turn: null,
    turnEndsAt: null,
    timedOut: false,
    opponentAway: null,
    pending: false,
    awaitingSnapshot: false,
    updateLog: [],
    syncRevision: 0,
};

export type GameAction =
    | { type: "game_updates"; matchId: string; updates: readonly GameUpdate[]; turn: number | null; turnEndsAt?: number | null; timedOut?: boolean }
    | { type: "room_created"; roomId: string }
    | { type: "room_updated"; roomId: string; players: string[] }
    | { type: "room_left" }
    | { type: "error"; message: string }
    | { type: "snapshot"; matchId: string; roomId: string; snapshot: MatchSnapshot; turn: number | null; turnEndsAt?: number | null }
    | { type: "player_disconnected"; matchId: string; userId: PlayerId; endsAt: number }
    | { type: "player_reconnected"; matchId: string; userId: PlayerId; turnEndsAt?: number | null }
    | { type: "shot_sent" }
    | { type: "connection_lost" }
    | { type: "snapshot_timeout" }
    | { type: "connected" }
    | { type: "lobby_request" };

function applyUpdate(state: GameState, matchId: string, update: GameUpdate): GameState
{
    if (update.type === "match_start")
    {
        const [first, second] = update.players;
        return {
            ...state,
            matchId,
            match:
            {
                status: "running",
                players: update.players,
                maxRounds: update.maxRounds,
                startingHp: 0,
                round: 0,
                roundWins: { [first]: 0, [second]: 0 },
                hp: {},
                turnId: first,
                shellCounts: { live: 0, blank: 0 },
            },
            lastShot: null,
            roundWinnerId: null,
            matchEnded: null,
            error: null,
            turnEndsAt: null,
            timedOut: false,
            opponentAway: null,
            awaitingSnapshot: false,
        };
    }
    // A stand-in can receive match_end without a match_start or snapshot (#118)
    if (update.type === "match_end")
    {
        if (state.matchId !== null && state.matchId !== matchId)
            return (state);
        return {
            ...state,
            matchId,
            roomId: null,
            roomPlayers: [],
            turnEndsAt: null,
            timedOut: false,
            opponentAway: null,
            awaitingSnapshot: false,
            matchEnded: { matchId, result: update.result },
        };
    }
    const match = state.match;
    if (match === null || matchId !== state.matchId)
        return (state);
    switch (update.type)
    {
        case "round_start":
            return {
                ...state,
                match:
                {
                    ...match,
                    round: update.round,
                    hp: update.hp,
                    startingHp: Math.max(...Object.values(update.hp)),
                },
            };
        case "loadout_announcement":
            return {
                ...state,
                match:
                {
                    ...match,
                    shellCounts: update.shellCounts,
                },
            };
        case "turn_start":
            return {
                ...state,
                match:
                {
                    ...match,
                    turnId: update.playerId,
                },
            };
        case "shot_outcome":
            return {
                ...state,
                lastShot: update,
                roundWinnerId: null,
                match:
                {
                    ...match,
                    hp: { ...match.hp, [update.targetId]: update.targetHp },
                    shellCounts:
                    {
                        ...match.shellCounts,
                        [update.shell]: match.shellCounts[update.shell] - 1,
                    },
                },
            };
        case "round_end":
            return {
                ...state,
                roundWinnerId: update.winnerId,
                match:
                {
                    ...match,
                    roundWins:
                    {
                        ...match.roundWins,
                        [update.winnerId]: (match.roundWins[update.winnerId] ?? 0) + 1,
                    },
                },
            };
    }
}

export function gameReducer(state: GameState, action: GameAction): GameState
{
    switch (action.type)
    {
        case "game_updates":
        {
            const hasMatchStart = action.updates.some((update) => update.type === "match_start");
            const applies = hasMatchStart || state.matchId === null || state.matchId === action.matchId;
            if (!applies)
                return (state);
            let next = state;
            for (const update of action.updates)
                next = applyUpdate(next, action.matchId, update);
            if (next.matchId !== action.matchId)
                return (state);
            const batch: GameUpdateBatch = {
                matchId: action.matchId,
                updates: action.updates,
            };
            return {
                ...next,
                updateLog: hasMatchStart ? [batch] : [...state.updateLog, batch],
                turn: next.matchId === action.matchId ? action.turn : next.turn,
                turnEndsAt: action.turnEndsAt !== undefined ? action.turnEndsAt : next.turnEndsAt,
                timedOut: action.timedOut ?? false,
                pending: false,
                error: null,
            };
        }
        case "room_created":
            return {
                ...initialGameState,
                roomId: action.roomId,
            };
        case "room_updated":
            return {
                ...state,
                roomId: action.roomId,
                roomPlayers: action.players,
                pending: false,
            };
        case "room_left":
            return (initialGameState);
        case "error":
            return {
                ...state,
                error: action.message,
                pending: false,
            };
        case "snapshot":
            if (action.snapshot.status === "running")
                return {
                    ...state,
                    matchId: action.matchId,
                    roomId: action.roomId,
                    roomPlayers: [...action.snapshot.players],
                    match: action.snapshot,
                    turn: action.turn,
                    lastShot: null,
                    roundWinnerId: null,
                    matchEnded: null,
                    turnEndsAt: action.turnEndsAt !== undefined ? action.turnEndsAt : null,
                    timedOut: false,
                    opponentAway: null,
                    pending: false,
                    awaitingSnapshot: false,
                    error: null,
                    updateLog: [],
                    syncRevision: state.syncRevision + 1,
                };
            return {
                ...state,
                matchId: action.matchId,
                match: null,
                roomId: null,
                roomPlayers: [],
                turn: null,
                turnEndsAt: null,
                timedOut: false,
                lastShot: null,
                roundWinnerId: null,
                opponentAway: null,
                pending: false,
                awaitingSnapshot: false,
                error: null,
                updateLog: [],
                syncRevision: state.syncRevision + 1,
                matchEnded:
                {
                    matchId: action.matchId,
                    result: action.snapshot.result,
                },
            };
        case "player_disconnected":
            if (action.matchId !== state.matchId)
                return (state);
            return {
                ...state,
                opponentAway:
                {
                    userId: action.userId,
                    endsAt: action.endsAt,
                },
            };
        case "player_reconnected":
            if (action.matchId !== state.matchId || state.opponentAway?.userId !== action.userId)
                return (state);
            return {
                ...state,
                opponentAway: null,
                turnEndsAt: action.turnEndsAt !== undefined ? action.turnEndsAt : state.turnEndsAt,
            };
        case "shot_sent":
            return {
                ...state,
                pending: true,
            };
        case "connection_lost":
            if (state.match === null)
                return {
                    ...state,
                    roomId: null,
                    roomPlayers: [],
                    pending: false,
                };
            if (state.matchEnded !== null)
                return {
                    ...state,
                    pending: false,
                };
            return {
                ...state,
                awaitingSnapshot: true,
            };
        case "snapshot_timeout":
            if (!state.awaitingSnapshot)
                return (state);
            if (state.match === null)
                return {
                    ...state,
                    awaitingSnapshot: false,
                };
            return {
                ...initialGameState,
                error: "The match is no longer available",
            };
        case "connected":
            if (state.match === null && state.matchEnded === null)
                return {
                    ...state,
                    awaitingSnapshot: true,
                };
            return (state);
        case "lobby_request":
            // A finished match's result would stay on screen and hide the Lobby's answer (#127 review)
            if (state.match === null && state.matchEnded !== null)
                return { ...initialGameState, pending: true };
            return {
                ...state,
                error: null,
                pending: true,
            };
    }
}
