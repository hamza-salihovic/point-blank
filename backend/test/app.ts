import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";

// The whole AppModule, configured like main.ts, on the test database
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

// Every table hangs off User, so CASCADE empties the whole schema
export async function resetDatabase(app: INestApplication): Promise<void> {
  await app.get(PrismaService).$executeRaw`TRUNCATE TABLE "User" CASCADE`;
}
