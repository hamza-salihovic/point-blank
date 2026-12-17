import { createHash, randomBytes } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

function digest(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(userId: string): Promise<{ key: string }> {
    const key = randomBytes(32).toString("base64url");
    const keyHash = digest(key);
    try {
      // One row per owner makes rotation atomic even for concurrent first requests.
      await this.prisma.apiKey.upsert({
        where: { userId },
        create: { userId, keyHash },
        update: { keyHash, createdAt: new Date(), revokedAt: null },
      });
    } catch (error) {
      // A session can outlive its account.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new UnauthorizedException();
      }
      throw error;
    }
    return { key };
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
