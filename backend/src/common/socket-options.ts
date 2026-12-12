import type { GatewayMetadata } from "@nestjs/websockets";

// Options for every gateway: they all share one Socket.IO server, and Nest builds it from the
// first gateway it scans, dropping any other gateway's options without a warning. So each gateway
// passes this same object, and the order modules are imported in can't change it.
//
// A connection that dies without closing (Wi-Fi gone, laptop asleep) is only noticed when a ping
// goes unanswered: within pingInterval + pingTimeout, 9 s here. Socket.IO's defaults take 45 s,
// a whole turn (#78), and until then a reconnecting tab can't take its seat back.
export const GATEWAY_OPTIONS = {
  pingInterval: 5_000,
  pingTimeout: 4_000,
} as const satisfies GatewayMetadata;
