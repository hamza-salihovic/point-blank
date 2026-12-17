import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { PUBLIC_API_REQUESTS_PER_MINUTE, PublicApiModule } from "./public-api.module";

export function setupPublicApiDocs(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("Point Blank public API")
    .setVersion("1")
    .setDescription(
      "Create a key on your profile under API key, or use POST /api/users/me/api-keys with your login cookie. " +
      `Enter the key in Authorize. All five operations share ${PUBLIC_API_REQUESTS_PER_MINUTE} requests per minute.`,
    )
    .addApiKey({ type: "apiKey", in: "header", name: "X-API-Key" }, "apiKey")
    .build();
  SwaggerModule.setup("api/public/docs", app, () =>
    SwaggerModule.createDocument(app, config, { include: [PublicApiModule] }),
  );
}
