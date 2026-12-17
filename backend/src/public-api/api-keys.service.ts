import { createHash, randomBytes } from "node:crypto";
import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { ApiKeyStatus, IssuedApiKey } from "@pointblank/shared";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

function digest(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async status(userId: string): Promise<ApiKeyStatus> {
    const active = await this.prisma.apiKey.findUnique({
      where: { userId, revokedAt: null },
      select: { createdAt: true },
    });
    return { createdAt: active?.createdAt.toISOString() ?? null };
  }

  async issue(userId: string, createOnly = false): Promise<IssuedApiKey> {
    const key = randomBytes(32).toString("base64url");
    const keyHash = digest(key);
    try {
      if (createOnly) {
        await this.create(userId, keyHash);
      } else {
        // One row per owner makes rotation atomic even for concurrent first requests.
        await this.prisma.apiKey.upsert({
          where: { userId },
          create: { userId, keyHash },
          update: { keyHash, createdAt: new Date(), revokedAt: null },
        });
      }
    } catch (error) {
      // A session can outlive its account.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new UnauthorizedException();
      }
      throw error;
    }
    return { key };
  }

  // Never replaces an active key. A revoked row is reused; otherwise the insert
  // collides with the active row on the primary key, also under concurrent requests.
  private async create(userId: string, keyHash: string): Promise<void> {
    const reused = await this.prisma.apiKey.updateMany({
      where: { userId, revokedAt: { not: null } },
      data: { keyHash, createdAt: new Date(), revokedAt: null },
    });
    if (reused.count === 1) return;
    try {
      await this.prisma.apiKey.create({ data: { userId, keyHash } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An API key is already active");
      }
      throw error;
    }
  }

  async ownerOf(key: string): Promise<string | null> {
    const active = await this.prisma.apiKey.findUnique({
      where: { keyHash: digest(key), revokedAt: null },
      select: { userId: true },
    });
    return active?.userId ?? null;
  }

  async revoke(userId: string): Promise<void> {
    await this.prisma.apiKey.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
