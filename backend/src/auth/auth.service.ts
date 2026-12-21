import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthUser, LoginPayload, RegisterPayload } from "@pointblank/shared";
import bcrypt from "bcryptjs";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { userIdFromToken } from "./session";

// Same cost as prisma/seed.ts
export const BCRYPT_ROUNDS = 12;

// Compared against when the email is unknown, so both login failures take the same time
const DUMMY_HASH = bcrypt.hashSync("no-such-user", BCRYPT_ROUNDS);

export const authUserSelect = {
  id: true,
  username: true,
  email: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(payload: RegisterPayload): Promise<AuthUser> {
    const passwordHash = await bcrypt.hash(payload.password, BCRYPT_ROUNDS);

    try {
      return await this.prisma.user.create({
        data: {
          username: payload.username,
          email: payload.email,
          passwordHash,
        },
        select: authUserSelect,
      });
    } catch (err) {
      // The unique index decides, not a findFirst before the insert (two parallel registers would both pass that)
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        throw new ConflictException("Username or email is already taken");
      }
      throw err;
    }
  }

  async login(payload: LoginPayload): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { email: payload.email },
      select: { ...authUserSelect, passwordHash: true },
    });
    const valid = await bcrypt.compare(
      payload.password,
      user?.passwordHash ?? DUMMY_HASH,
    );

    // One message for both cases, so login can't be used to check which emails exist
    if (!user?.passwordHash || !valid) {
      throw new UnauthorizedException("Invalid email or password");
    }
    // Rebuilt by hand so the hash can't slip into the response
    return { id: user.id, username: user.username, email: user.email };
  }

  private findUser(userId: string): Promise<AuthUser | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: authUserSelect,
    });
  }

  async sessionUser(token: unknown): Promise<AuthUser | null> {
    const userId = await userIdFromToken(this.jwt, token);
    return userId ? this.findUser(userId) : null;
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.findUser(userId);
    // A valid token for a deleted user is still a logged-out user
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }

  signToken(user: AuthUser): Promise<string> {
    return this.jwt.signAsync({ sub: user.id });
  }
}
