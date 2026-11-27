import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';
import { LEAD_SELECT, type LeadRow } from './leads.mapper';
import { LeadsService, type Actor } from './leads.service';

const S = Prisma.sql;
const COLUMNS = ['email', 'firstName', 'lastName', 'company', 'jobTitle', 'phone', 'website', 'linkedinUrl', 'country', 'location', 'industry', 'companySize', 'status', 'source', 'createdAt'] as const;

/** RFC 4180 quoting, plus a guard so a spreadsheet never runs a cell that starts with = + - @ as a formula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

@Injectable()
export class LeadsExportService {
  constructor(private readonly prisma: PrismaService, private readonly leads: LeadsService, private readonly audit: AuditService) {}

  /** Streams every matching lead in keyset batches, so memory stays flat however large the export is. */
  async stream(workspaceId: string, actor: Actor, o: { q?: string; filter?: unknown; listId?: string; segmentId?: string }, res: Response) {
    const where = await this.leads.where(workspaceId, o); // validates the filter before any bytes are sent
    const types = await this.leads.customTypes(workspaceId);
    const customKeys = Object.keys(types).sort();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.write('﻿' + [...COLUMNS, 'tags', ...customKeys.map((k) => `custom.${k}`)].map(csvCell).join(',') + '\r\n');

    let total = 0;
    let cursor = null as { t: string; id: string } | null;
    let closed = false;
    res.on('close', () => { closed = true; });
    for (;;) {
      if (closed) break;
      const after: Prisma.Sql = cursor ? S`AND (l.created_at, l.id) > (${cursor.t}::timestamptz, ${cursor.id}::uuid)` : Prisma.empty;
      const rows: (LeadRow & { sortKey: string })[] = await this.prisma.$queryRaw<(LeadRow & { sortKey: string })[]>(S`SELECT ${LEAD_SELECT}, l.created_at::text AS "sortKey" FROM leads l WHERE ${where} ${after} ORDER BY l.created_at, l.id LIMIT 1000`);
      if (rows.length === 0) break;
      const tags = await this.prisma.$queryRaw<{ lead_id: string; names: string }[]>(S`SELECT lt.lead_id, string_agg(t.name, '; ' ORDER BY lower(t.name)) AS names FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = ANY(${rows.map((r) => r.id)}::uuid[]) GROUP BY lt.lead_id`);
      const tagMap = new Map(tags.map((t) => [t.lead_id, t.names]));
      res.write(rows.map((r) => [...COLUMNS.map((c) => (r as unknown as Record<string, unknown>)[c]), tagMap.get(r.id) ?? '', ...customKeys.map((k) => ((r.custom ?? {}) as Record<string, unknown>)[k] ?? '')].map(csvCell).join(',') + '\r\n').join(''));
      total += rows.length;
      const last: LeadRow & { sortKey: string } = rows[rows.length - 1]!;
      cursor = { t: last.sortKey, id: last.id };
      if (rows.length < 1000) break;
    }
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'leads.export', metadata: { rows: total }, ip: actor.ip });
    res.end();
  }
}
