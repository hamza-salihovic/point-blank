import { Module } from "@nestjs/common";
import { PresenceStore } from "./presence-store";
import { DEFAULT_PRESENCE_OFFLINE_GRACE_MS, PRESENCE_OFFLINE_GRACE_MS } from "./presence.tokens";

// Leaf module with zero feature dependencies, so FriendsModule, UsersModule, ChatModule,
// and PresenceModule can all share the single in-memory PresenceStore without cycles.
@Module({
  providers: [
    { provide: PRESENCE_OFFLINE_GRACE_MS, useValue: DEFAULT_PRESENCE_OFFLINE_GRACE_MS },
    {
      provide: PresenceStore,
      inject: [PRESENCE_OFFLINE_GRACE_MS],
      useFactory: (offlineGraceMs: number) => new PresenceStore(offlineGraceMs),
    },
  ],
  exports: [PresenceStore],
})
export class PresenceStateModule {}
