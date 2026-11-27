import { describe, expect, it } from 'vitest';
import { createWorkspaceSchema, inviteSchema, onboardingSchema, updateWorkspaceSchema } from './workspaces';

describe('workspace schemas', () => {
  it('validates time zones and defaults to UTC', () => {
    expect(createWorkspaceSchema.parse({ name: 'Acme' }).timezone).toBe('UTC');
    expect(createWorkspaceSchema.safeParse({ name: 'Acme', timezone: 'Mars/Base' }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: 'Acme', timezone: 'Asia/Kolkata' }).success).toBe(true);
  });
  it('rejects unknown onboarding keys (strict) and short names', () => {
    expect(onboardingSchema.safeParse({ role: 'founder', isAdmin: true }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: 'A' }).success).toBe(false);
  });
  it('invites cannot grant owner and update needs a change', () => {
    expect(inviteSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: 'a@b.co', role: 'member' }).success).toBe(true);
    expect(updateWorkspaceSchema.safeParse({}).success).toBe(false);
  });
});
