import { PipeTransform, Injectable } from "@nestjs/common";
import { WsException } from "@nestjs/websockets";
import { ZodSchema } from "zod";

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodSchema) {}

  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new WsException({
        message: "Validation failed",
        issues: result.error.issues,
      });
    }
    return result.data;
  }
}
