import type { INestApplication } from "@nestjs/common";
import { ThrottlerStorage, ThrottlerStorageService } from "@nestjs/throttler";
import { Test, type TestingModuleBuilder } from "@nestjs/testing";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";

// The whole AppModule, configured like main.ts, on the test database. `configure` can
// override providers, such as a limit a test needs looser.
export async function createTestApp(
  configure: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<INestApplication> {
  const moduleRef = await configure(
    Test.createTestingModule({
      imports: [AppModule],
    }),
  ).compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

// Every table hangs off User, so CASCADE empties the whole schema
export async function resetDatabase(app: INestApplication): Promise<void> {
  // Tests reuse the same app, loopback IP and accounts. Clear in-memory limits too.
  for (const store of app.get<ThrottlerStorageService>(ThrottlerStorage, { each: true })) {
    store.onApplicationShutdown();
  }
  await app.get(PrismaService).$executeRaw`TRUNCATE TABLE "User" CASCADE`;
}
