import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";

// Shared by main.ts and the e2e tests, so the tests run the app exactly as it is served
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api");
  app.use(cookieParser());
  // Only Caddy's local site follows the published port. Keep custom origins intact.
  const webOrigin = new URL(process.env.WEB_ORIGIN || "https://localhost");
  if (process.env.HTTPS_PORT && webOrigin.protocol === "https:" && webOrigin.hostname === "localhost") {
    webOrigin.port = process.env.HTTPS_PORT;
  }
  app.enableCors({
    origin: webOrigin.origin,
    credentials: true,
  });
}
