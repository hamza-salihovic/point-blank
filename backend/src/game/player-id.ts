import type { Socket } from "socket.io";

interface PlayerSocketData {
  userId: string;
}

// A player's id is the user id from their session cookie. The handshake sets it
// once; handlers read it from here, never from a payload.
export function setPlayerId(client: Socket, userId: string): void {
  (client.data as PlayerSocketData).userId = userId;
}

export function getPlayerId(client: Socket): string {
  return (client.data as PlayerSocketData).userId;
}
