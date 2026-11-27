import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type LeadStatus } from '@prisma/client';
import { emailSchema, LEAD_STATUSES, leadFieldsSchema, MAX_IMPORT_ROWS, type FieldType } from '@niansmail/shared';
import type { z } from 'zod';
import type { importBatchSchema, importOptionsSchema } from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';
import { coerceCustom, LeadsService, type Actor } from './leads.service';

type Options = z.infer<typeof importOptionsSchema>;
type Row = z.infer<typeof importBatchSchema>['rows'][number];
const FIELD_KEYS = ['firstName', 'lastName', 'company', 'jobTitle', 'phone', 'website', 'linkedinUrl', 'country', 'location', 'industry', 'companySize', 'source'] as const;
const MAX_ERRORS = 100;

interface Prepared { row: number; email: string; fields: Partial<Record<(typeof FIELD_KEYS)[number], string | null>>; custom: Record<string, string | number | boolean | null>; status?: LeadStatus; tags: string[] }
export interface ImportError { row: number; email?: string; message: string }

const parseStatus = (raw: string): LeadStatus | null => {
  const k = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (LEAD_STATUSES as readonly string[]).includes(k) ? (k as LeadStatus) : null;
};

/**
 * Chunked CSV import. The browser parses the file and sends already-mapped rows in batches of up to 500, so progress is
 * real and no request is long. Each batch is one transaction and is idempotent: replaying a batch changes nothing.
 * Existing leads are never silently overwritten: the default fills only empty fields.
 */
@Injectable()
export class ImportsService {
  constructor(private readonly prisma: PrismaService, private readonly leads: LeadsService, private readonly audit: AuditService) {}

  async start(workspaceId: string, actor: Actor, options: Options) {
    if (options.listId && !(await this.prisma.list.findFirst({ where: { id: options.listId, workspaceId } }))) throw new NotFoundException('List not found.');
    const imp = await this.prisma.leadImport.create({ data: { workspaceId, createdBy: actor.userId, filename: options.filename, totalRows: options.totalRows, options: options as Prisma.InputJsonObject } });
    return this.view(imp);
  }

  private view(i: { id: string; filename: string; status: string; totalRows: number; processed: number; created: number; updated: number; skipped: number; invalid: number; errors: unknown; createdAt: Date; finishedAt: Date | null }) {
    return { id: i.id, filename: i.filename, status: i.status, totalRows: i.totalRows, processed: i.processed, created: i.created, updated: i.updated, skipped: i.skipped, invalid: i.invalid, errors: i.errors as ImportError[], createdAt: i.createdAt, finishedAt: i.finishedAt };
  }

  async list(workspaceId: string) {
    return (await this.prisma.leadImport.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 20 })).map((i) => this.view(i));
  }
  async get(workspaceId: string, id: string) {
    const i = await this.prisma.leadImport.findFirst({ where: { id, workspaceId } });
    if (!i) throw new NotFoundException('Import not found.');
    return this.view(i);
  }

  private prepare(raw: Row, rowNo: number, types: Record<string, FieldType>): Prepared | ImportError {
    const get = (k: string) => (raw[k] ?? '').toString().trim();
    const email = emailSchema.safeParse(get('email'));
    if (!email.success) return { row: rowNo, email: get('email') || undefined, message: email.error.issues[0]?.message ?? 'Invalid email.' };
    const fields: Prepared['fields'] = {};
    const parsed = leadFieldsSchema.partial().safeParse(Object.fromEntries(FIELD_KEYS.map((k) => [k, get(k) || undefined])));
    if (!parsed.success) return { row: rowNo, email: email.data, message: `${parsed.error.issues[0]?.path[0]}: ${parsed.error.issues[0]?.message}` };
    for (const k of FIELD_KEYS) { const v = parsed.data[k]; if (v) fields[k] = v; }
    const custom: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) if (k.startsWith('custom.') && (v ?? '').toString().trim() !== '') custom[k.slice(7)] = v;
    let coerced: Prepared['custom'] = {};
    try { coerced = coerceCustom(custom, types); } catch (e) { return { row: rowNo, email: email.data, message: (e as Error).message }; }
    let status: LeadStatus | undefined;
    if (get('status')) { const s = parseStatus(get('status')); if (!s) return { row: rowNo, email: email.data, message: `Unknown status "${get('status')}".` }; status = s; }
    const tags = get('tags').split(/[;,|]/).map((t) => t.trim()).filter(Boolean).slice(0, 20);
    return { row: rowNo, email: email.data, fields, custom: coerced, status, tags };
  }

  async batch(workspaceId: string, importId: string, actor: Actor, input: z.infer<typeof importBatchSchema>) {
    const imp = await this.prisma.leadImport.findFirst({ where: { id: importId, workspaceId } });
    if (!imp) throw new NotFoundException('Import not found.');
    if (imp.status !== 'running') throw new BadRequestException('This import is already finished.');
    if (input.batchIndex <= imp.lastBatch) return this.view(imp); // a retry of a batch that already landed
    if (input.batchIndex !== imp.lastBatch + 1) throw new BadRequestException('Batches must be sent in order.');
    if (imp.processed + input.rows.length > Math.min(imp.totalRows, MAX_IMPORT_ROWS)) throw new BadRequestException('More rows were sent than the import declared.');
    const options = imp.options as unknown as Options;
    const types = await this.leads.customTypes(workspaceId);

    const errors: ImportError[] = [];
    const byEmail = new Map<string, Prepared>();
    let invalid = 0, skipped = 0;
    input.rows.forEach((raw, i) => {
      const p = this.prepare(raw, imp.processed + i + 2, types); // +2: header row, then 1-based
      if ('message' in p) { invalid++; errors.push(p); return; }
      const first = byEmail.get(p.email);
      if (!first) { byEmail.set(p.email, p); return; }
      // The same email twice in the file: keep one lead, merge by the chosen strategy, report the repeat.
      skipped++; errors.push({ row: p.row, email: p.email, message: `Repeats row ${first.row}; merged into one lead.` });
      if (options.duplicates === 'overwrite') { Object.assign(first.fields, p.fields); Object.assign(first.custom, p.custom); first.status = p.status ?? first.status; }
      else if (options.duplicates === 'fill_empty') { for (const k of FIELD_KEYS) if (!first.fields[k] && p.fields[k]) first.fields[k] = p.fields[k]; first.custom = { ...p.custom, ...first.custom }; first.status ??= p.status; }
      first.tags = [...new Set([...first.tags, ...p.tags])];
    });

    let created = 0, updated = 0;
    await this.prisma.$transaction(async (tx) => {
      const emails = [...byEmail.keys()];
      const existing = new Map((await tx.lead.findMany({ where: { workspaceId, email: { in: emails } } })).map((l) => [l.email, l]));
      const touched: string[] = [];
      const tagMap = await this.leads.ensureTags(tx, workspaceId, [...options.tags, ...[...byEmail.values()].flatMap((p) => p.tags)]);
      const tagIdsFor = (p: Prepared) => [...new Set([...options.tags, ...p.tags].map((n) => tagMap.get(n.toLowerCase())).filter(Boolean) as string[])];
      const tagLinks: { leadId: string; tagId: string }[] = [];
      const acts: { workspaceId: string; leadId: string; type: string; data: Prisma.InputJsonObject; actorId: string }[] = [];

      for (const p of byEmail.values()) {
        const ex = existing.get(p.email);
        const source = p.fields.source ?? options.source ?? 'import';
        let id: string;
        if (!ex || ex.deletedAt) {
          const data = { ...p.fields, source, status: p.status ?? 'new', customFields: p.custom as Prisma.InputJsonObject, deletedAt: null };
          const lead = ex ? await tx.lead.update({ where: { id: ex.id }, data }) : await tx.lead.create({ data: { workspaceId, email: p.email, ...data } });
          id = lead.id; created++;
        } else if (options.duplicates === 'skip') { skipped++; errors.push({ row: p.row, email: p.email, message: 'Already exists; skipped.' }); continue; }
        else {
          const patch: Prisma.LeadUncheckedUpdateInput = {};
          for (const k of FIELD_KEYS) { const v = p.fields[k]; if (v && (options.duplicates === 'overwrite' || !ex[k])) (patch as Record<string, unknown>)[k] = v; }
          const merged = options.duplicates === 'overwrite' ? { ...(ex.customFields as object), ...p.custom } : { ...p.custom, ...(ex.customFields as object) };
          patch.customFields = merged as Prisma.InputJsonObject;
          if (p.status && options.duplicates === 'overwrite') patch.status = p.status;
          await tx.lead.update({ where: { id: ex.id }, data: patch });
          id = ex.id; updated++;
        }
        touched.push(id);
        for (const tagId of tagIdsFor(p)) tagLinks.push({ leadId: id, tagId });
        acts.push({ workspaceId, leadId: id, type: 'imported', data: { importId }, actorId: actor.userId });
      }
      if (tagLinks.length) await tx.leadTag.createMany({ data: tagLinks, skipDuplicates: true });
      if (options.listId && touched.length) await tx.listLead.createMany({ data: touched.map((leadId) => ({ listId: options.listId!, leadId })), skipDuplicates: true });
      if (acts.length) await tx.leadActivity.createMany({ data: acts });
      const prev = (imp.errors as unknown as ImportError[]) ?? [];
      await tx.leadImport.update({
        where: { id: importId },
        data: { processed: { increment: input.rows.length }, created: { increment: created }, updated: { increment: updated }, skipped: { increment: skipped }, invalid: { increment: invalid }, lastBatch: input.batchIndex, errors: [...prev, ...errors].slice(0, MAX_ERRORS) as unknown as Prisma.InputJsonArray },
      });
    });
    return this.get(workspaceId, importId);
  }

  async finish(workspaceId: string, importId: string, actor: Actor) {
    const imp = await this.prisma.leadImport.findFirst({ where: { id: importId, workspaceId } });
    if (!imp) throw new NotFoundException('Import not found.');
    if (imp.status === 'running') {
      await this.prisma.leadImport.update({ where: { id: importId }, data: { status: 'completed', finishedAt: new Date() } });
      await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'leads.import', targetType: 'import', targetId: importId, metadata: { created: imp.created, updated: imp.updated, skipped: imp.skipped, invalid: imp.invalid }, ip: actor.ip });
    }
    return this.get(workspaceId, importId);
  }
}
