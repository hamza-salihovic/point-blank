import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";

// Shared by main.ts and the e2e tests, so the tests run the app exactly as it is served
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api");
  app.use(cookieParser());
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? "https://localhost",
    credentials: true,
  });
}
