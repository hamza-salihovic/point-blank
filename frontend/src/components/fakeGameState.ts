import type { MatchResult, PlayerId, RunningMatchSnapshot, ShotOutcome } from "@pointblank/shared";

export const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
export const ENEMY_ID = "22222222-2222-4222-8222-222222222222";
export const MATCH_ID = "33333333-3333-4333-8333-333333333333";

export const fakeUsernames: Record<string, string> =
{
    [PLAYER_ID]: "johuber",
    [ENEMY_ID]: "vpoka",
};

export const fakeMatchResult: { matchId: string; result: MatchResult } =
{
    matchId: MATCH_ID,
    result: {
        kind: "forfeit",
        winnerId: PLAYER_ID,
        roundWins: { [PLAYER_ID]: 1, [ENEMY_ID]: 0 },
    },
};

// Reuses `RunningMatchSnapshot` as the client view shape for demo rendering.
// In live matches (#43), the server does NOT send `game:snapshot` during normal play;
// the client reduces `game:updates` into this shape and only gets `game:snapshot` on reconnect.
export const fakeGameState: RunningMatchSnapshot =
{
    status: "running",
    players: [PLAYER_ID, ENEMY_ID],
    maxRounds: 3,
    startingHp: 3,
    round: 2,
    roundWins: { [PLAYER_ID]: 1, [ENEMY_ID]: 0 },
    hp: { [PLAYER_ID]: 3, [ENEMY_ID]: 2 },
    turnId: PLAYER_ID,
    shellCounts: { live: 2, blank: 1 },
};

export const fakeLastShot: ShotOutcome =
{
    type: "shot_outcome",
    shooterId: ENEMY_ID,
    targetId: PLAYER_ID,
    shell: "blank",
    targetHp: 3,
};

export const fakeRoundWinnerId: PlayerId | null = null;
