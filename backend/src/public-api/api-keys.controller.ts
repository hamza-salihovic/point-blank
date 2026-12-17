import { Controller, Delete, Header, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { type AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ApiKeysService } from "./api-keys.service";

@Controller("users/me/api-keys")
@UseGuards(JwtAuthGuard)
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @Post()
  @Header("Cache-Control", "no-store")
  issue(@Req() req: AuthedRequest): Promise<{ key: string }> {
    return this.keys.issue(req.userId);
  }

  @Delete()
  @HttpCode(204)
  revoke(@Req() req: AuthedRequest): Promise<void> {
    return this.keys.revoke(req.userId);
  }
}
