import { describe, expect, it } from "vitest";
import { ChatGateway } from "../chat/chat.gateway";
import { GameGateway } from "../game/game.gateway";
import { PresenceGateway } from "../presence/presence.gateway";
import { GATEWAY_OPTIONS } from "./socket-options";

// Where @WebSocketGateway(options) stores its options (GATEWAY_OPTIONS in @nestjs/websockets/constants)
const OPTIONS_METADATA = "websockets:gateway_options";

// Nest builds the one Socket.IO server from the first gateway it scans and ignores the options
// of the others, so every gateway has to pass the same object: then the module order in
// app.module.ts can't decide whether a dead connection is noticed in 9 s or in 45
describe("GATEWAY_OPTIONS", () => {
  it.each([
    ["GameGateway", GameGateway],
    ["ChatGateway", ChatGateway],
    ["PresenceGateway", PresenceGateway],
  ])("%s passes the shared options", (_name, gateway) => {
    expect(Reflect.getMetadata(OPTIONS_METADATA, gateway)).toBe(GATEWAY_OPTIONS);
  });
});
