import { Prisma } from '@prisma/client';
import type { LeadDto, LeadStatus } from '@niansmail/shared';

/** Columns every lead query selects, aliased to the API's camelCase names. */
export const LEAD_SELECT = Prisma.sql`
  l.id, l.email, l.first_name AS "firstName", l.last_name AS "lastName", l.company, l.job_title AS "jobTitle", l.phone, l.website,
  l.linkedin_url AS "linkedinUrl", l.country, l.location, l.industry, l.company_size AS "companySize", l.status::text AS status, l.source,
  l.owner_id AS "ownerId", l.custom_fields AS custom, l.last_activity_at AS "lastActivityAt", l.created_at AS "createdAt", l.updated_at AS "updatedAt"`;

export interface LeadRow {
  id: string; email: string; firstName: string | null; lastName: string | null; company: string | null; jobTitle: string | null; phone: string | null;
  website: string | null; linkedinUrl: string | null; country: string | null; location: string | null; industry: string | null; companySize: string | null;
  status: string; source: string | null; ownerId: string | null; custom: unknown; lastActivityAt: Date | null; createdAt: Date; updatedAt: Date;
}

export function rowToDto(row: LeadRow, tags: string[] = [], lists: string[] = []): LeadDto {
  return {
    id: row.id, email: row.email, firstName: row.firstName, lastName: row.lastName, company: row.company, jobTitle: row.jobTitle, phone: row.phone,
    website: row.website, linkedinUrl: row.linkedinUrl, country: row.country, location: row.location, industry: row.industry, companySize: row.companySize,
    status: row.status as LeadStatus, source: row.source, ownerId: row.ownerId,
    custom: (row.custom ?? {}) as LeadDto['custom'], tags, lists,
    lastActivityAt: row.lastActivityAt ? row.lastActivityAt.toISOString() : null, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}
