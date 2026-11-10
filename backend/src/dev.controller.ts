import { Controller, Get, NotFoundException } from "@nestjs/common";
import { PrismaService } from "./prisma/prisma.service";

@Controller("dev")
export class DevController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("users")
  async listUsers(): Promise<{ id: string; username: string }[]> {
    if (process.env.NODE_ENV === "production") {
      throw new NotFoundException();
    }

    return this.prisma.user.findMany({
      select: { id: true, username: true },
      orderBy: { username: "asc" },
    });
  }
}
