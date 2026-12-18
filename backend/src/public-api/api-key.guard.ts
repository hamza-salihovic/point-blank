import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthedRequest } from "../auth/jwt-auth.guard";
import { ApiKeysService } from "./api-keys.service";

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly keys: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const key = req.get("X-API-Key");
    if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw new UnauthorizedException();
    const owner = await this.keys.ownerOf(key);
    if (!owner) throw new UnauthorizedException();
    req.userId = owner;
    return true;
  }
}
