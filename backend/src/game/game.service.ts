import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  gameMatchEndedSchema,
  gameStateSchema,
  type GameMatchEndedPayload,
  type GameState,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { MATCH_ENGINE, type MatchEngine } from "./match-engine";
import { getPlayerId } from "./player-id";

const MAX_PLAYERS_PER_ROOM = 2;

// Socket.IO room for a lobby room. Every socket also sits in a private Socket.IO room named
// after its id; ids never contain ":", so a player-chosen roomId can't address another socket.
function channel(roomId: string): string {
  return `lobby:${roomId}`;
}

@Injectable()
export class GameService {
  private readonly logger = new Logger(GameService.name);
  private server!: Server;
  // roomId → seats in join order, each player id → the socket holding the seat.
  // A user's other tabs share the player id but hold no seat.
  private rooms = new Map<string, Map<string, string>>();
  private matches = new Map<string, GameState>(); // roomId → running match

  constructor(@Inject(MATCH_ENGINE) private readonly engine: MatchEngine) {}

  setServer(server: Server): void {
    this.server = server;
  }

  createRoom(client: Socket, roomId: string): void {
    if (this.rooms.has(roomId)) {
      this.emitError(client, "Room already exists");
      return;
    }

    const refusal = this.seatRefusal(client);
    if (refusal) {
      this.emitError(client, refusal);
      return;
    }

    client.join(channel(roomId));
    this.rooms.set(roomId, new Map([[getPlayerId(client), client.id]]));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_created", payload);
    this.broadcastPlayers(roomId);
  }

  joinRoom(client: Socket, roomId: string): void {
    const players = this.rooms.get(roomId);
    if (!players) {
      this.emitError(client, "Room does not exist");
      return;
    }

    const refusal = this.seatRefusal(client, players);
    if (refusal) {
      this.emitError(client, refusal);
      return;
    }

    client.join(channel(roomId));
    players.set(getPlayerId(client), client.id);
    this.broadcastPlayers(roomId);

    if (players.size === MAX_PLAYERS_PER_ROOM) {
      this.startMatch(roomId, players);
    }
  }

  leaveRoom(client: Socket, roomId: string): void {
    if (this.seatOf(client) !== roomId) {
      this.emitError(client, "You are not in this room");
      return;
    }

    // Leave the channel first: the socket is still connected, unlike on a disconnect,
    // and must not hear the room_updated or match_ended that vacating the seat sends
    client.leave(channel(roomId));
    this.vacateSeat(roomId, getPlayerId(client));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_left", payload);
  }

  handleDisconnect(client: Socket): void {
    const roomId = this.seatOf(client);
    if (roomId) {
      this.vacateSeat(roomId, getPlayerId(client));
    }
  }

  // The room where this socket holds its user's seat. Only the tab holding the seat counts:
  // another tab of the same user can neither leave nor give it up by closing.
  private seatOf(client: Socket): string | undefined {
    const playerId = getPlayerId(client);
    for (const [roomId, players] of this.rooms) {
      if (players.get(playerId) === client.id) {
        return roomId;
      }
    }
    return undefined;
  }

  // Frees a seat, whether its player left or lost the connection. Takes no socket, and does
  // nothing when the seat is already free, so a later caller holding only ids can use it.
  private vacateSeat(roomId: string, playerId: string): void {
    const players = this.rooms.get(roomId);
    if (!players?.delete(playerId)) {
      return;
    }
    this.logger.log(`Removed player ${playerId} from room ${roomId}`);

    // a running match ends by forfeit and closes the room;
    // otherwise delete the room if empty
    if (this.matches.has(roomId)) {
      this.forfeitMatch(roomId, playerId);
    } else if (players.size === 0) {
      this.rooms.delete(roomId);
    } else {
      this.broadcastPlayers(roomId);
    }
  }

  // Returns why this client may not take a seat, or null if it may.
  // `players` is the target room's seats when joining; undefined when creating.
  private seatRefusal(
    client: Socket,
    players?: Map<string, string>,
  ): string | null {
    const playerId = getPlayerId(client);
    for (const room of this.rooms.values()) {
      if (room.has(playerId)) {
        return "You are already in a room";
      }
    }
    if (players && players.size >= MAX_PLAYERS_PER_ROOM) {
      return "Room is full";
    }
    return null;
  }

  private startMatch(roomId: string, players: Map<string, string>): void {
    const state = this.engine.createMatch(
      Array.from(players.keys()) as [string, string],
    );
    // Parsed on the way out: whatever the engine keeps beyond the public contract
    // (the hidden shell order) is stripped, and a malformed state is never sent
    const publicState = gameStateSchema.parse(state);
    this.matches.set(roomId, state);
    this.logger.log(`Match ${state.matchId} started in room ${roomId}`);
    this.server.to(channel(roomId)).emit("game:state_update", publicState);
  }

  // A player left mid-match: the other player wins by forfeit.
  private forfeitMatch(roomId: string, leaverId: string): void {
    const match = this.matches.get(roomId);
    if (!match) {
      return;
    }

    const winner = match.players.find((p) => p.userId !== leaverId);
    if (winner) {
      const payload: GameMatchEndedPayload = {
        matchId: match.matchId,
        winnerUserId: winner.userId,
        reason: "forfeit",
      };
      this.server
        .to(channel(roomId))
        .emit("game:match_ended", gameMatchEndedSchema.parse(payload));
      this.logger.log(
        `Match ${match.matchId} in room ${roomId}: ${winner.userId} wins by forfeit`,
      );
    }
    this.closeRoom(roomId);
  }

  // A finished match closes its room: everyone left in it is unseated and may create or join another.
  private closeRoom(roomId: string): void {
    this.server.in(channel(roomId)).socketsLeave(channel(roomId));
    this.rooms.delete(roomId);
    this.matches.delete(roomId);
    this.logger.log(`Room ${roomId} closed`);
  }

  private broadcastPlayers(roomId: string): void {
    const payload: LobbyRoomUpdatedPayload = {
      roomId,
      players: Array.from(this.rooms.get(roomId)?.keys() ?? []),
    };
    this.server.to(channel(roomId)).emit("lobby:room_updated", payload);
  }

  private emitError(client: Socket, message: string): void {
    const payload: LobbyErrorPayload = { message };
    client.emit("lobby:error", payload);
  }
}
