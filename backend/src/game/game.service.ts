import { Injectable, Logger } from "@nestjs/common";
import type {
  LobbyErrorPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";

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
  private rooms = new Map<string, Set<string>>(); // roomId → set of client ids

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
    this.rooms.set(roomId, new Set([client.id]));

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
    players.add(client.id);
    this.broadcastPlayers(roomId);
  }

  handleDisconnect(client: Socket): void {
    for (const [roomId, players] of this.rooms) {
      if (players.has(client.id)) {
        players.delete(client.id);
        this.logger.log(`Removed ${client.id} from room ${roomId}`);

        // delete the room if empty
        if (players.size === 0) {
          this.rooms.delete(roomId);
        } else {
          this.broadcastPlayers(roomId);
        }
      }
    }
  }

  // Returns why this client may not take a seat, or null if it may.
  // `players` is the target room's seats when joining; undefined when creating.
  private seatRefusal(client: Socket, players?: Set<string>): string | null {
    for (const room of this.rooms.values()) {
      if (room.has(client.id)) {
        return "You are already in a room";
      }
    }
    if (players && players.size >= MAX_PLAYERS_PER_ROOM) {
      return "Room is full";
    }
    return null;
  }

  private broadcastPlayers(roomId: string): void {
    const payload: LobbyRoomUpdatedPayload = {
      roomId,
      players: Array.from(this.rooms.get(roomId) ?? []),
    };
    this.server.to(channel(roomId)).emit("lobby:room_updated", payload);
  }

  private emitError(client: Socket, message: string): void {
    const payload: LobbyErrorPayload = { message };
    client.emit("lobby:error", payload);
  }
}
