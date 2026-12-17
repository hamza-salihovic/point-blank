import { Controller, Delete, Get, Header, HttpCode, Post, Query, Req, UseGuards } from "@nestjs/common";
import {
  issueApiKeyQuerySchema,
  type ApiKeyStatus,
  type IssueApiKeyQuery,
  type IssuedApiKey,
} from "@pointblank/shared";
import { type AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { ApiKeysService } from "./api-keys.service";

@Controller("users/me/api-keys")
@UseGuards(JwtAuthGuard)
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  status(@Req() req: AuthedRequest): Promise<ApiKeyStatus> {
    return this.keys.status(req.userId);
  }

  @Post()
  @Header("Cache-Control", "no-store")
  issue(
    @Req() req: AuthedRequest,
    @Query(new ZodBodyPipe(issueApiKeyQuerySchema)) query: IssueApiKeyQuery,
  ): Promise<IssuedApiKey> {
    return this.keys.issue(req.userId, query.create === "only");
  }

  @Delete()
  @HttpCode(204)
  revoke(@Req() req: AuthedRequest): Promise<void> {
    return this.keys.revoke(req.userId);
  }
}
