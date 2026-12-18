import {
  Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Param, Post, Put, Req, UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse, ApiConflictResponse, ApiCreatedResponse, ApiNoContentResponse,
  ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiSecurity, ApiTags,
  ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { ThrottlerGuard } from "@nestjs/throttler";
import { type MinimalUser, minimalUserSchema, userIdSchema } from "@pointblank/shared";
import type { AuthedRequest } from "../auth/jwt-auth.guard";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { FriendsService } from "../friends/friends.service";
import { PrismaService } from "../prisma/prisma.service";
import { UsersService } from "../users/users.service";
import { ApiKeyGuard } from "./api-key.guard";
import {
  type Rename, renameSchema, type V1Friends, v1FriendsSchema, type V1User, v1UserSchema,
} from "./public-api.schemas";

@ApiTags("Players and friends")
@ApiSecurity("apiKey")
@ApiUnauthorizedResponse({ description: "Missing, invalid or revoked API key" })
@ApiTooManyRequestsResponse({
  description: "Request limit reached",
  headers: { "Retry-After": { description: "Seconds before retrying", schema: { type: "integer" } } },
})
@Controller("public/v1")
@UseGuards(ApiKeyGuard, ThrottlerGuard)
export class PublicApiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly friends: FriendsService,
  ) {}

  @Put("users/me")
  @ApiOperation({ summary: "Change your username" })
  @ApiOkResponse({ standardSchema: minimalUserSchema })
  @ApiBadRequestResponse({ description: "Provide only a valid username" })
  @ApiConflictResponse({ description: "Username taken" })
  async rename(
    @Req() req: AuthedRequest,
    @Body({ schema: renameSchema, pipes: [new ZodBodyPipe(renameSchema)] }) body: Rename,
  ): Promise<MinimalUser> {
    const { id, username } = await this.users.updateProfile(req.userId, { username: body.username });
    return { id, username };
  }

  @Get("users/:id")
  @ApiOperation({ summary: "Look up a player", description: "Uploaded avatars require a login cookie." })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ standardSchema: v1UserSchema })
  @ApiBadRequestResponse({ description: "Invalid player ID" })
  @ApiNotFoundResponse({ description: "Player not found" })
  async getUser(@Param("id", new ZodBodyPipe(userIdSchema)) id: string): Promise<V1User> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, avatarUrl: true },
    });
    if (!user) throw new NotFoundException("Unknown user ID");
    return user;
  }

  @Get("friends")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List your friends, requests and blocked players" })
  @ApiOkResponse({ standardSchema: v1FriendsSchema })
  async listFriends(@Req() req: AuthedRequest): Promise<V1Friends> {
    return v1FriendsSchema.parse(await this.friends.list(req.userId));
  }

  @Post("friends/:id")
  @ApiOperation({ summary: "Send a request or accept an incoming one" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiCreatedResponse({ description: "Request sent or accepted" })
  @ApiBadRequestResponse({ description: "Invalid ID or your own ID" })
  @ApiNotFoundResponse({ description: "Player missing or blocked" })
  @ApiConflictResponse({ description: "Already requested or friends" })
  async sendOrAccept(@Req() req: AuthedRequest, @Param("id") id: string): Promise<void> {
    const target = await this.friends.resolveTarget(id, req.userId, "Cannot be friends with yourself");
    await this.friends.sendRequest(req.userId, target);
  }

  @Delete("friends/:id")
  @HttpCode(204)
  @ApiOperation({ summary: "Remove a friendship or cancel a pending request" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiNoContentResponse({ description: "Friendship or request removed" })
  @ApiBadRequestResponse({ description: "Invalid ID or your own ID" })
  @ApiNotFoundResponse({ description: "No friendship or request" })
  async remove(@Req() req: AuthedRequest, @Param("id") id: string): Promise<void> {
    const target = await this.friends.resolveTarget(id, req.userId, "Cannot unfriend yourself");
    await this.friends.removeFriend(req.userId, target);
  }
}
