import { isIPv6 } from "node:net";
import type { INestApplication } from "@nestjs/common";
import cookieParser from "cookie-parser";
import { setupPublicApiDocs } from "./public-api/public-api.docs";

// Shared by main.ts and the e2e tests, so the tests run the app exactly as it is served
export function configureApp(app: INestApplication): void {
  // Only Caddy publishes a port. Trust the nearest hop for the client IP.
  app.getHttpAdapter().getInstance().set("trust proxy", 1);
  app.setGlobalPrefix("api");
  setupPublicApiDocs(app);
  app.use(cookieParser());
  const host = process.env.PUBLIC_HOST?.toLowerCase() || "localhost";
  const port = process.env.HTTPS_PORT || "443";
  const suffix = port === "443" ? "" : `:${port}`;
  // Node recognizes scoped IPv6 (fe80::1%eno1), but URLs don't support the zone.
  // Keep localhost working while Caddy reports the invalid host to Compose.
  const publicHost = isIPv6(host) ? URL.parse(`https://[${host}]`)?.hostname ?? "localhost" : host;
  app.enableCors({
    origin: [`https://localhost${suffix}`, `https://${publicHost}${suffix}`],
    credentials: true,
  });
}
