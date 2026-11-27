import { z } from 'zod';

/** Contract for the M2 auth API. The web forms validate with these same schemas. */
export const emailSchema = z
  .string({ required_error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email address.')
  .max(254, 'That email address is too long.')
  .email('Enter a valid email address, like name@company.com.');

export const passwordSchema = z
  .string({ required_error: 'Enter a password.' })
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use 128 characters or fewer.');

/** Names appear in email subjects and logs, so line breaks and control characters are refused. */
export const noControlChars = /^[^\u0000-\u001f\u007f]*$/;
export const CONTROL_CHARS_MESSAGE = 'Remove line breaks and special control characters.';

export const signupSchema = z.object({
  name: z.string({ required_error: 'Enter your name.' }).trim().min(1, 'Enter your name.').max(100, 'Use 100 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE),
  email: emailSchema,
  password: passwordSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Enter your password.' }).min(1, 'Enter your password.'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export interface PasswordStrength { score: 0 | 1 | 2 | 3 | 4; label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong' }

/** Simple, deterministic guidance for the signup meter. It is feedback, not the acceptance rule. */
export function passwordStrength(pw: string): PasswordStrength {
  if (pw.length < 10) return { score: 0, label: 'Too short' };
  let points = 0;
  if (pw.length >= 14) points++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) points++;
  if (/\d/.test(pw)) points++;
  if (/[^A-Za-z0-9]/.test(pw)) points++;
  if (/^(.)\1+$/.test(pw)) points = 0;
  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  return { score, label: (['Weak', 'Fair', 'Good', 'Strong'] as const)[score - 1]! };
}

export const tokenSchema = z.string({ required_error: 'This link is incomplete.' }).min(20, 'This link is invalid.').max(200, 'This link is invalid.');
export const verifyEmailSchema = z.object({ token: tokenSchema });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: tokenSchema, password: passwordSchema });
export const updateProfileSchema = z.object({ name: signupSchema.shape.name });

/** The shape returned by POST /auth/login, POST /auth/register and GET /me. */
export interface MeResponse {
  user: { id: string; email: string; name: string; emailVerified: boolean };
  workspaces: { id: string; name: string; slug: string; role: 'owner' | 'admin' | 'member' | 'viewer'; timezone: string }[];
  activeWorkspaceId: string | null;
}
