import { Module } from "@nestjs/common"
import { GameRecorderService, DEFAULT_MATCH_HISTORY_DIR, MATCH_HISTORY_DIR } from "./gameRecorder.service"
import { PrismaModule } from "../prisma/prisma.module"
import { GameEventsModule } from "./events"

@Module({
	imports: [ PrismaModule, GameEventsModule ],
	providers: [ GameRecorderService, { provide: MATCH_HISTORY_DIR, useValue: DEFAULT_MATCH_HISTORY_DIR } ]
})
export class GameRecorderModule {}