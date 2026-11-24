import type { GameState, GameMatchEndedPayload } from "@pointblank/shared"

export const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
export const ENEMY_ID = "22222222-2222-4222-8222-222222222222";

export const fakeUsernames: Record<string, string> = 
{
    [PLAYER_ID]: "johuber",
    [ENEMY_ID]: "vpoka",
};

export const fakeMatchResult: GameMatchEndedPayload =
{
    matchId: "33333333-3333-4333-8333-333333333333",
    winnerUserId: PLAYER_ID,
    reason: "forfeit",
};

export const fakeGameState: GameState = 
{
    matchId: "33333333-3333-4333-8333-333333333333",
    players: [
        { userId: PLAYER_ID, hp: 3, roundWins: 1},
        {userId: ENEMY_ID, hp: 2, roundWins: 0},
    ],
    totalShells: 3,
    liveCount: 2,
    blankCount: 1,
    newLoadout: false,
    currentTurnUserId: PLAYER_ID,
    lastAction: {
        shooterUserId: ENEMY_ID,
        target: "opponent",
        shell: "blank",
    },
    round: 2,
    roundsToWin: 2,
    roundWinnerUserId: null,
    matchWinnerUserId: null,
}
