import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException,
  Get, Header, Post, Req, Res, UnauthorizedException, UseGuards,
} from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { emailSchema, usernameSchema, type FortyTwoStatus } from "@pointblank/shared";
import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AUTH_COOKIE, FLOW_COOKIE, authCookieOptions, setAuthCookie } from "./auth-cookie";
import { AuthService, authUserSelect } from "./auth.service";
import { FLOW_TTL, FortyTwoService, nonce } from "./forty-two.service";
import { JwtAuthGuard, type AuthedRequest } from "./jwt-auth.guard";

@Controller("auth/42")
export class FortyTwoController {
  constructor(
    private readonly oauth: FortyTwoService,
    private readonly auth: AuthService,
    private readonly db: PrismaService,
  ) {}

  private checkOrigin(req: Request) {
    if (!this.oauth.enabled || req.headers.origin !== this.oauth.origin) {
      throw new ForbiddenException();
    }
  }

  @Get("status")
  @Header("Cache-Control", "no-store")
  async status(@Req() req: Request): Promise<FortyTwoStatus> {
    const me = await this.auth.sessionUser(req.cookies[AUTH_COOKIE]);
    const account = me && await this.db.user.findUnique({
      where: { id: me.id },
      select: { fortyTwoId: true, seedLogin: true, passwordHash: true },
    });
    return {
      origin: this.oauth.enabled ? this.oauth.origin ?? null : null,
      linked: !!account?.fortyTwoId,
      canLink: !!account && !account.seedLogin && !account.fortyTwoId,
      passwordless: !!account && !account.passwordHash,
    };
  }

  @Post("start")
  @UseGuards(ThrottlerGuard)
  async start(@Req() req: Request, @Res({ passthrough: true }) res: Response,
    @Body("kind") kind: unknown) {
    this.checkOrigin(req);
    if (kind !== "register" && kind !== "login") throw new BadRequestException();
    if (await this.auth.sessionUser(req.cookies[AUTH_COOKIE])) throw new ConflictException();
    const state = nonce();
    this.bind(res, this.oauth.save({ kind, state }));
    return { url: this.oauth.authorizationUrl(state) };
  }

  @Post("link")
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  async link(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response,
    @Body("password") password: unknown) {
    this.checkOrigin(req);
    const user = await this.db.user.findUnique({ where: { id: req.userId } });
    if (!user?.passwordHash || user.seedLogin || user.fortyTwoId ||
        typeof password !== "string" || !await bcrypt.compare(password, user.passwordHash)) {
      throw new UnauthorizedException();
    }
    const state = nonce();
    this.bind(res, this.oauth.save({
      kind: "link", state, userId: req.userId, session: req.cookies[AUTH_COOKIE],
    }));
    return { url: this.oauth.authorizationUrl(state) };
  }

  private bind(res: Response, key: string) {
    res.cookie(FLOW_COOKIE, key, { ...authCookieOptions, maxAge: FLOW_TTL });
  }

  @Get("callback")
  async callback(@Req() req: Request, @Res() res: Response) {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    const flow = this.oauth.lookup(req.cookies[FLOW_COOKIE]);
    if (!flow || flow.kind === "pending" || flow.state !== req.query.state) {
      return res.redirect("/login?oauth=expired");
    }
    this.oauth.remove(req.cookies[FLOW_COOKIE]);
    res.clearCookie(FLOW_COOKIE, authCookieOptions);
    let failure = flow.kind === "link" ? "/profile/" + flow.userId : "/" + flow.kind;
    const { code } = req.query;

    try {
      const session = req.cookies[AUTH_COOKIE];
      const me = await this.auth.sessionUser(session);
      if (flow.kind === "link") {
        if (me?.id !== flow.userId || session !== flow.session) return res.redirect("/login?oauth=expired");
        failure = "/profile/" + me.username;
      } else if (me) return res.redirect("/lobby");
      if (req.query.error || typeof code !== "string" || !code) return res.redirect(failure + "?oauth=failed");
      const identity = await this.oauth.identity(code);
      if (flow.kind === "link" && me) {
        // Never replace a link, even when two callbacks race.
        const updated = await this.db.user.updateMany({
          where: { id: me.id, fortyTwoId: null, seedLogin: null },
          data: { fortyTwoId: identity.id },
        });
        return res.redirect("/profile/" + me.username + (updated.count ? "?oauth=linked" : "?oauth=failed"));
      }
      const user = await this.db.user.findUnique({
        where: { fortyTwoId: identity.id }, select: authUserSelect,
      });
      if (flow.kind === "login") {
        if (!user) return res.redirect("/login?oauth=unknown");
        setAuthCookie(res, await this.auth.signToken(user));
        return res.redirect("/lobby");
      }
      const email = emailSchema.parse(identity.email);
      if (user || await this.db.user.findUnique({ where: { email }, select: { id: true } })) {
        return res.redirect("/register?oauth=exists");
      }
      this.bind(res, this.oauth.save({
        kind: "pending", formId: nonce(), id: identity.id, email,
        suggestion: identity.login.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 20),
      }));
      return res.redirect("/register/42");
    } catch {
      // Provider errors can contain credentials. Only return fixed local messages.
      return res.redirect(failure + "?oauth=failed");
    }
  }

  @Get("pending")
  @Header("Cache-Control", "no-store")
  pending(@Req() req: Request) {
    const flow = this.oauth.lookup(req.cookies[FLOW_COOKIE]);
    if (flow?.kind !== "pending") throw new UnauthorizedException();
    return { username: flow.suggestion, formId: flow.formId };
  }

  @Post("finish")
  @UseGuards(ThrottlerGuard)
  async finish(@Req() req: Request, @Res({ passthrough: true }) res: Response,
    @Body("username") input: unknown, @Body("formId") formId: unknown) {
    this.checkOrigin(req);
    const username = usernameSchema.safeParse(input);
    if (!username.success) throw new BadRequestException();
    if (await this.auth.sessionUser(req.cookies[AUTH_COOKIE])) throw new ForbiddenException();
    // Another tab may have replaced the shared cookie since this form loaded.
    const flow = this.oauth.lookup(req.cookies[FLOW_COOKIE]);
    if (flow?.kind !== "pending" || flow.formId !== formId) throw new UnauthorizedException();
    this.oauth.remove(req.cookies[FLOW_COOKIE]);
    try {
      const user = await this.db.user.create({
        data: { username: username.data, email: flow.email, fortyTwoId: flow.id },
        select: authUserSelect,
      });
      res.clearCookie(FLOW_COOKIE, authCookieOptions);
      setAuthCookie(res, await this.auth.signToken(user));
      return user;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        if (await this.db.user.findUnique({ where: { username: username.data }, select: { id: true } })) {
          this.bind(res, this.oauth.save(flow));
          throw new ConflictException("Username taken");
        }
        throw new ForbiddenException();
      }
      throw error;
    }
  }
}
