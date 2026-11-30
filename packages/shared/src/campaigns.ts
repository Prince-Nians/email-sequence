import { z } from 'zod';
import { CONTROL_CHARS_MESSAGE, noControlChars } from './auth';

/**
 * A campaign draft: a name, the sequence of steps (a tree: if/else steps hold two branches), the sending schedule, what
 * starts the sequence for a lead, and which mailbox sends it. Saving a draft stores exactly this; running it (the workflow
 * engine) compiles a published copy later, so a draft can be edited without touching anything that is running.
 */
export const STEP_TYPES = ['email', 'wait', 'condition', 'filter', 'tag', 'field', 'webhook', 'notify', 'linkedin_task', 'whatsapp', 'sms', 'stop'] as const;
export type StepTypeName = (typeof STEP_TYPES)[number];

export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'active', 'paused', 'completed', 'cancelled', 'archived'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const MAX_STEPS = 100;
export const MAX_STEP_DEPTH = 6;
export const MAX_CAMPAIGNS_PER_WORKSPACE = 200;
const MAX_JSON_FIELD = 20_000;

export interface StepInput {
  id: string;
  type: StepTypeName;
  config: Record<string, string>;
  /** A `filter` step's conditions, as the editor keeps them. Stored as given and checked when the campaign is published. */
  filter?: unknown;
  yes?: StepInput[];
  no?: StepInput[];
}

const jsonSize = (v: unknown) => { try { return JSON.stringify(v)?.length ?? 0; } catch { return Infinity; } };

const stepSchema: z.ZodType<StepInput> = z.lazy(() => z.object({
  id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Step ids use letters, numbers, - and _.'),
  type: z.enum(STEP_TYPES),
  config: z.record(z.string().max(MAX_JSON_FIELD)).refine((c) => Object.keys(c).length <= 20, 'A step has too many settings.'),
  filter: z.unknown().optional().refine((f) => jsonSize(f) <= MAX_JSON_FIELD, 'A filter is too large.'),
  yes: z.array(stepSchema).max(MAX_STEPS).optional(),
  no: z.array(stepSchema).max(MAX_STEPS).optional(),
}));

/** Counts every step, including inside branches, and how deep the branches go. */
export function measureSteps(steps: StepInput[], depth = 1): { count: number; depth: number; ids: string[] } {
  let count = 0;
  let deepest = depth;
  const ids: string[] = [];
  for (const s of steps) {
    count += 1;
    ids.push(s.id);
    for (const branch of [s.yes, s.no]) {
      if (!branch) continue;
      const m = measureSteps(branch, depth + 1);
      count += m.count; deepest = Math.max(deepest, m.depth); ids.push(...m.ids);
    }
  }
  return { count, depth: deepest, ids };
}

export const stepsSchema = z.array(stepSchema).max(MAX_STEPS).superRefine((steps, ctx) => {
  const m = measureSteps(steps);
  if (m.count > MAX_STEPS) ctx.addIssue({ code: 'custom', message: `A campaign can have up to ${MAX_STEPS} steps.` });
  if (m.depth > MAX_STEP_DEPTH) ctx.addIssue({ code: 'custom', message: `If/else branches can go ${MAX_STEP_DEPTH} levels deep.` });
  if (new Set(m.ids).size !== m.ids.length) ctx.addIssue({ code: 'custom', message: 'Two steps share an id.' });
});

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:00.');
export const campaignSettingsSchema = z.object({
  timezone: z.string().min(1).max(64),
  days: z.array(z.enum(DAYS)).max(7),
  startTime: time,
  endTime: time,
  dailyLimit: z.number().int().min(1).max(500),
  stopOnReply: z.boolean(),
  trackOpens: z.boolean(),
  trackClicks: z.boolean(),
});

export const campaignTriggerSchema = z.object({
  type: z.enum(['manual', 'list_added', 'tag_added', 'status_changed', 'field_updated', 'scheduled']),
  config: z.record(z.string().max(500)).refine((c) => Object.keys(c).length <= 10, 'The trigger has too many settings.'),
  filter: z.unknown().refine((f) => jsonSize(f) <= MAX_JSON_FIELD, 'The filter is too large.'),
});

const nameSchema = z.string({ required_error: 'Name the campaign.' }).trim().min(1, 'Name the campaign.').max(120, 'Use 120 characters or fewer.').regex(noControlChars, CONTROL_CHARS_MESSAGE);

export const saveCampaignSchema = z.object({
  name: nameSchema,
  steps: stepsSchema.default([]),
  settings: campaignSettingsSchema.nullable().default(null),
  trigger: campaignTriggerSchema.nullable().default(null),
  mailboxId: z.string().uuid().nullable().default(null),
  /** Required when updating: the version the editor loaded. A save over a newer version is refused, never merged silently. */
  version: z.number().int().min(1).optional(),
});
export type SaveCampaignInput = z.infer<typeof saveCampaignSchema>;

export interface CampaignDto {
  id: string;
  name: string;
  status: CampaignStatus;
  steps: StepInput[];
  settings: z.infer<typeof campaignSettingsSchema> | null;
  trigger: z.infer<typeof campaignTriggerSchema> | null;
  mailboxId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface CampaignSummaryDto {
  id: string; name: string; status: CampaignStatus; stepCount: number; emailCount: number; mailboxId: string | null; updatedAt: string;
}
