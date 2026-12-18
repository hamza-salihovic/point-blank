import { z } from "zod";

export const apiKeyStatusSchema = z.strictObject({
  createdAt: z.iso.datetime().nullable(),
});

// Only the issuance response contains the secret.
export const issuedApiKeySchema = z.strictObject({
  key: z.string().min(1),
});

// POST ?create=only refuses with 409 instead of replacing an active key.
export const issueApiKeyQuerySchema = z.strictObject({
  create: z.literal("only").optional(),
});

export type ApiKeyStatus = z.infer<typeof apiKeyStatusSchema>;
export type IssuedApiKey = z.infer<typeof issuedApiKeySchema>;
export type IssueApiKeyQuery = z.infer<typeof issueApiKeyQuerySchema>;
