import type { Socket } from "socket.io";

interface SocketUserData {
  userId: string;
}

// The user id from the session cookie. The handshake (SocketAuth) sets it once; every
// gateway reads it from here, never from a payload.
export function setSocketUserId(client: Socket, userId: string): void {
  (client.data as SocketUserData).userId = userId;
}

export function getSocketUserId(client: Socket): string {
  return (client.data as SocketUserData).userId;
}

// Every socket of a user joins this Socket.IO room, so user-targeted events (chat, presence)
// reach all of that user's open tabs.
export function userChannel(userId: string): string {
  return `user:${userId}`;
}
