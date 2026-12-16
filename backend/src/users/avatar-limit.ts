import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor, ServiceUnavailableException } from "@nestjs/common";
import { finalize } from "rxjs";
import type { AuthedRequest } from "../auth/jwt-auth.guard";

// Runs after authentication and before Multer starts buffering the upload.
@Injectable()
export class AvatarLimit implements NestInterceptor {
	private readonly attempts = new Map<string, number[]>();
	private active = 0;

	intercept(context: ExecutionContext, next: CallHandler) {
		const { userId } = context.switchToHttp().getRequest<AuthedRequest>();
		const now = Date.now();
		const recent = (this.attempts.get(userId) ?? []).filter(at => now - at < 60_000);
		if (recent.length >= 5) {
			throw new HttpException("Try again in a minute", 429);
		}
		if (this.active >= 8) {
			throw new ServiceUnavailableException("Avatar uploads are busy");
		}
		recent.push(now);
		this.attempts.set(userId, recent);
		setTimeout(() => {
			if (this.attempts.get(userId) === recent) this.attempts.delete(userId);
		}, 60_000).unref();

		this.active++;
		return next.handle().pipe(finalize(() => this.active--));
	}
}
