import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { AUTH_COOKIE } from "./auth-cookie";
import { userIdFromToken } from "./session";

export type AuthedRequest = Request & { userId: string };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const userId = await userIdFromToken(this.jwt, req.cookies?.[AUTH_COOKIE]);
    if (!userId) {
      throw new UnauthorizedException();
    }

    req.userId = userId;
    return true;
  }
}
