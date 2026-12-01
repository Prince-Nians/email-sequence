import { SAMPLE_LEAD, type TemplateLead } from '@niansmail/shared';
import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from './prisma.service';

/** The lead a test message is filled in from: a real lead of this workspace when one is chosen, otherwise the sample lead. */
export async function loadTemplateLead(prisma: PrismaService, workspaceId: string, leadId?: string): Promise<TemplateLead> {
  if (!leadId) return SAMPLE_LEAD;
  const l = await prisma.lead.findFirst({ where: { id: leadId, workspaceId, deletedAt: null } });
  if (!l) throw new NotFoundException('Lead not found.');
  const custom = (typeof l.customFields === 'object' && l.customFields !== null && !Array.isArray(l.customFields) ? l.customFields : {}) as Record<string, string | number | boolean | null>;
  return { email: l.email, firstName: l.firstName, lastName: l.lastName, company: l.company, jobTitle: l.jobTitle, website: l.website, industry: l.industry, country: l.country, location: l.location, custom };
}
