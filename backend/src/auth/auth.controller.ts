import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  loginSchema,
  registerSchema,
  type AuthUser,
  type LoginPayload,
  type RegisterPayload,
} from "@pointblank/shared";
import type { Request, Response } from "express";
import { ThrottlerGuard } from "@nestjs/throttler";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { AUTH_COOKIE, AUTH_TTL_SECONDS, authCookieOptions } from "./auth-cookie";
import { AuthService } from "./auth.service";
import { JwtAuthGuard, type AuthedRequest } from "./jwt-auth.guard";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // A new player is logged in right away
  @Post("register")
  @UseGuards(ThrottlerGuard)
  async register(
    @Body(new ZodBodyPipe(registerSchema)) body: RegisterPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthUser> {
    const user = await this.auth.register(body);
    await this.setAuthCookie(res, user);
    return user;
  }

  @Post("login")
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  async login(
    @Body(new ZodBodyPipe(loginSchema)) body: LoginPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthUser> {
    const user = await this.auth.login(body);
    await this.setAuthCookie(res, user);
    return user;
  }

  @Post("logout")
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    res.clearCookie(AUTH_COOKIE, authCookieOptions);
  }

  // First page load is a session check. A visitor who hasn't logged in is expected.
  @Get("session")
  @Header("Cache-Control", "no-store")
  async session(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthUser | void> {
    const user = await this.auth.sessionUser(req.cookies?.[AUTH_COOKIE]);
    if (!user) {
      res.status(204);
      return;
    }
    return user;
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@Req() req: AuthedRequest): Promise<AuthUser> {
    return this.auth.me(req.userId);
  }

  private async setAuthCookie(res: Response, user: AuthUser): Promise<void> {
    const token = await this.auth.signToken(user);
    res.cookie(AUTH_COOKIE, token, {
      ...authCookieOptions,
      maxAge: AUTH_TTL_SECONDS * 1000,
    });
  }
}
