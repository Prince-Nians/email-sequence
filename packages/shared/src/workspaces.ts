import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, emailSchema, noControlChars } from './auth';

export const timezoneSchema = z.string().min(1).max(64).refine((tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}, 'Choose a valid time zone, like Europe/London.');

/** What onboarding learns about the team. Optional, never used for authorization. */
export const onboardingSchema = z.object({
  website: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(80).optional(),
  companySize: z.enum(['1-10', '11-50', '51-200', '201-1000', '1000+']).optional(),
  role: z.enum(['founder', 'sales_leader', 'sdr', 'other']).optional(),
  outreachFor: z.enum(['own_company', 'clients']).optional(),
  teamSize: z.enum(['1-2', '3-10', '11-50', '50+']).optional(),
  experience: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).optional(),
  channels: z.enum(['email_only', 'multichannel']).optional(),
}).strict();
export type Onboarding = z.infer<typeof onboardingSchema>;

export const workspaceNameSchema = z.string({ required_error: 'Enter a workspace name.' }).trim().min(2, 'Use at least 2 characters.').max(80, 'Use 80 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE);

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  timezone: timezoneSchema.default('UTC'),
  onboarding: onboardingSchema.optional(),
});
export const updateWorkspaceSchema = z.object({ name: workspaceNameSchema.optional(), timezone: timezoneSchema.optional() })
  .refine((v) => v.name !== undefined || v.timezone !== undefined, 'Change at least one field.');

export const INVITABLE_ROLES = ['admin', 'member', 'viewer'] as const;
export const inviteSchema = z.object({ email: emailSchema, role: z.enum(INVITABLE_ROLES, { errorMap: () => ({ message: 'Choose admin, member or viewer.' }) }) });
export const updateMemberSchema = z.object({ role: z.enum(['owner', 'admin', 'member', 'viewer']) });
export const acceptInviteSchema = z.object({ token: z.string().min(20).max(200) });
