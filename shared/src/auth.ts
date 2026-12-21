import { z } from "zod";

// Lowercased so "Hamza" and "hamza" can't be two accounts (the @unique index is case-sensitive)
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters")
  .max(20, "Username can be at most 20 characters")
  .regex(/^[a-z0-9_]+$/, "Only letters, numbers and _");

// Normalised so "A@x.com" and "a@x.com" are the same account on register and login
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .check(z.email("Invalid email address"))
  .max(254, "Email can be at most 254 characters");

// Never trimmed: the hash compares exact bytes
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(64, "Password can be at most 64 characters")
  .refine((val) => new TextEncoder().encode(val).length <= 72, { error: "Password is too long. Letters with accents and emoji take more space, so use fewer of them." });

export const registerSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});

// Login only checks the shape; whether the password is right is decided by the hash
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

// What the client gets back from register, login, /api/auth/session and /api/auth/me (never the password hash)
export const authUserSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.string(),
});

export type RegisterPayload = z.infer<typeof registerSchema>;
export type LoginPayload = z.infer<typeof loginSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;

export type FortyTwoStatus = {
  origin: string | null;
  linked: boolean;
  canLink: boolean;
  passwordless: boolean;
};
