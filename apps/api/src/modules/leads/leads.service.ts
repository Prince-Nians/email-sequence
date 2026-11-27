import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FieldType, LeadDto } from '@niansmail/shared';
import type { z } from 'zod';
import type { bulkActionSchema, createLeadSchema, mergeSchema, updateLeadSchema } from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';
import { compileFilter } from './filter-compiler';
import { LEAD_SELECT, rowToDto, type LeadRow } from './leads.mapper';

const S = Prisma.sql;
export const MAX_BULK = 100_000;

export interface ListQuery { limit: number; cursor?: string; sort: string; dir: 'asc' | 'desc'; q?: string; filter?: unknown; listId?: string; segmentId?: string; withTotal: boolean }
export interface Actor { userId: string; ip?: string | null }

const SORTS: Record<string, { expr: Prisma.Sql; cast: string }> = {
  createdAt: { expr: S`l.created_at`, cast: 'timestamptz' },
  lastActivity: { expr: S`COALESCE(l.last_activity_at, l.created_at)`, cast: 'timestamptz' },
  email: { expr: S`l.email`, cast: 'text' },
  name: { expr: S`(COALESCE(lower(l.last_name), '') || ' ' || COALESCE(lower(l.first_name), '') || ' ' || l.email)`, cast: 'text' },
  company: { expr: S`(COALESCE(lower(l.company), '') || ' ' || l.email)`, cast: 'text' },
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/** Custom values are validated and stored in their declared type, so filters and exports can rely on them. */
export function coerceCustom(values: Record<string, unknown>, types: Record<string, FieldType>): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, v] of Object.entries(values)) {
    const type = types[key];
    if (!type) throw new BadRequestException(`Unknown custom field "${key}". Create it in Settings first.`);
    if (v === null || v === '') { out[key] = null; continue; }
    if (type === 'number') { const n = Number(v); if (!Number.isFinite(n)) throw new BadRequestException(`${key} needs a number.`); out[key] = n; }
    else if (type === 'boolean') { const b = typeof v === 'boolean' ? v : /^(true|false)$/i.test(String(v)) ? String(v).toLowerCase() === 'true' : undefined; if (b === undefined) throw new BadRequestException(`${key} needs true or false.`); out[key] = b; }
    else if (type === 'date') { const s = String(v); const t = /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s) : NaN; if (Number.isNaN(t)) throw new BadRequestException(`${key} needs a date like 2026-03-01.`); out[key] = new Date(t).toISOString(); }
    else out[key] = String(v).slice(0, 500);
  }
  return out;
}

@Injectable()
export class LeadsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async customTypes(workspaceId: string): Promise<Record<string, FieldType>> {
    const defs = await this.prisma.customFieldDef.findMany({ where: { workspaceId } });
    return Object.fromEntries(defs.map((d) => [d.key, d.type as FieldType]));
  }

  /** WHERE clause (over alias l) for a workspace plus optional search, list, segment and filter. */
  async where(workspaceId: string, o: { q?: string; filter?: unknown; listId?: string; segmentId?: string }): Promise<Prisma.Sql> {
    const parts: Prisma.Sql[] = [S`l.workspace_id = ${workspaceId}::uuid`, S`l.deleted_at IS NULL`];
    const types = await this.customTypes(workspaceId);
    if (o.segmentId) {
      const seg = await this.prisma.segment.findFirst({ where: { id: o.segmentId, workspaceId } });
      if (!seg) throw new NotFoundException('Segment not found.');
      const f = compileFilter(seg.filter, { customTypes: types });
      if (f) parts.push(f);
    }
    const f = compileFilter(o.filter, { customTypes: types });
    if (f) parts.push(f);
    if (o.listId) parts.push(S`EXISTS (SELECT 1 FROM list_leads ll WHERE ll.lead_id = l.id AND ll.list_id = ${o.listId}::uuid)`);
    for (const word of (o.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      const p = `%${escapeLike(word)}%`;
      parts.push(S`(l.email ILIKE ${p} ESCAPE '\\' OR l.first_name ILIKE ${p} ESCAPE '\\' OR l.last_name ILIKE ${p} ESCAPE '\\' OR l.company ILIKE ${p} ESCAPE '\\' OR l.job_title ILIKE ${p} ESCAPE '\\')`);
    }
    return Prisma.join(parts, ' AND ');
  }

  private async withTags(rows: LeadRow[]): Promise<LeadDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const tags = await this.prisma.$queryRaw<{ lead_id: string; name: string }[]>(S`SELECT lt.lead_id, t.name FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = ANY(${ids}::uuid[]) ORDER BY lower(t.name)`);
    const byLead = new Map<string, string[]>();
    for (const t of tags) byLead.set(t.lead_id, [...(byLead.get(t.lead_id) ?? []), t.name]);
    return rows.map((r) => rowToDto(r, byLead.get(r.id) ?? []));
  }

  // ---- list (keyset pagination: stable and fast at any depth) ----

  async list(workspaceId: string, q: ListQuery) {
    const sort = SORTS[q.sort];
    if (!sort) throw new BadRequestException('Unknown sort.');
    const where = await this.where(workspaceId, q);
    const dir = q.dir === 'asc' ? Prisma.raw('ASC') : Prisma.raw('DESC');
    const cmp = q.dir === 'asc' ? Prisma.raw('>') : Prisma.raw('<');
    let after = Prisma.empty;
    if (q.cursor) {
      let c: { v: string; id: string };
      try { c = JSON.parse(Buffer.from(q.cursor, 'base64url').toString()); } catch { throw new BadRequestException('The page cursor is not valid.'); }
      if (typeof c.v !== 'string' || !/^[0-9a-f-]{36}$/i.test(c.id)) throw new BadRequestException('The page cursor is not valid.');
      after = S`AND (${sort.expr}, l.id) ${cmp} (${c.v}::${Prisma.raw(sort.cast)}, ${c.id}::uuid)`;
    }
    const rows = await this.prisma.$queryRaw<(LeadRow & { sortKey: string })[]>(
      S`SELECT ${LEAD_SELECT}, (${sort.expr})::text AS "sortKey" FROM leads l WHERE ${where} ${after} ORDER BY ${sort.expr} ${dir}, l.id ${dir} LIMIT ${q.limit + 1}`);
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    const nextCursor = rows.length > q.limit && last ? Buffer.from(JSON.stringify({ v: last.sortKey, id: last.id })).toString('base64url') : null;
    let total: number | undefined;
    if (q.withTotal && !q.cursor) total = (await this.prisma.$queryRaw<{ n: number }[]>(S`SELECT count(*)::int AS n FROM leads l WHERE ${where}`))[0]!.n;
    return { data: await this.withTags(page), nextCursor, total };
  }

  async count(workspaceId: string, o: { filter?: unknown; q?: string; listId?: string; segmentId?: string }) {
    const where = await this.where(workspaceId, o);
    return (await this.prisma.$queryRaw<{ n: number }[]>(S`SELECT count(*)::int AS n FROM leads l WHERE ${where}`))[0]!.n;
  }

  // ---- single lead ----

  private async rowById(workspaceId: string, id: string): Promise<LeadRow> {
    const rows = await this.prisma.$queryRaw<LeadRow[]>(S`SELECT ${LEAD_SELECT} FROM leads l WHERE l.workspace_id = ${workspaceId}::uuid AND l.id = ${id}::uuid AND l.deleted_at IS NULL`);
    if (!rows[0]) throw new NotFoundException('Lead not found.');
    return rows[0];
  }

  async get(workspaceId: string, id: string) {
    const row = await this.rowById(workspaceId, id);
    const [[lead], lists, notes, activity, owner] = await Promise.all([
      this.withTags([row]),
      this.prisma.list.findMany({ where: { workspaceId, leads: { some: { leadId: id } } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.leadNote.findMany({ where: { leadId: id, workspaceId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.leadActivity.findMany({ where: { leadId: id, workspaceId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      row.ownerId ? this.prisma.user.findUnique({ where: { id: row.ownerId }, select: { id: true, name: true } }) : null,
    ]);
    const authorIds = [...new Set([...notes.map((n) => n.authorId), ...activity.map((a) => a.actorId)].filter(Boolean) as string[])];
    const authors = authorIds.length ? await this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } }) : [];
    const name = (uid: string | null) => authors.find((a) => a.id === uid)?.name ?? null;
    return {
      lead: lead!, lists, owner,
      notes: notes.map((n) => ({ id: n.id, body: n.body, author: name(n.authorId), createdAt: n.createdAt })),
      activity: activity.map((a) => ({ id: a.id, type: a.type, data: a.data, actor: name(a.actorId), createdAt: a.createdAt })),
    };
  }

  async activity(tx: Prisma.TransactionClient | PrismaService, workspaceId: string, leadId: string, type: string, data: Prisma.InputJsonValue | null, actorId: string | null) {
    await tx.leadActivity.create({ data: { workspaceId, leadId, type, data: data ?? Prisma.JsonNull, actorId } });
  }

  /** Creates tags that do not exist yet and returns name -> id. Case-insensitive match to existing names. */
  async ensureTags(tx: Prisma.TransactionClient, workspaceId: string, names: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const raw of [...new Set(names.map((n) => n.trim()).filter(Boolean))]) {
      const existing = await tx.tag.findFirst({ where: { workspaceId, name: { equals: raw, mode: 'insensitive' } } });
      const tag = existing ?? (await tx.tag.create({ data: { workspaceId, name: raw } }));
      out.set(raw.toLowerCase(), tag.id);
    }
    return out;
  }

  async create(workspaceId: string, actor: Actor, input: z.infer<typeof createLeadSchema>): Promise<LeadDto> {
    const custom = coerceCustom(input.custom ?? {}, await this.customTypes(workspaceId));
    const { tags, custom: _c, ownerId, ...fields } = input;
    if (ownerId) await this.assertMember(workspaceId, ownerId);
    const id = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.lead.findUnique({ where: { workspaceId_email: { workspaceId, email: input.email } } });
      if (existing && !existing.deletedAt) throw new ConflictException('A lead with this email already exists.');
      const data = { ...fields, ownerId: ownerId ?? null, customFields: custom as Prisma.InputJsonObject };
      const lead = existing
        ? await tx.lead.update({ where: { id: existing.id }, data: { ...data, deletedAt: null } }) // re-adding a deleted lead restores it
        : await tx.lead.create({ data: { workspaceId, ...data } });
      if (tags?.length) {
        const map = await this.ensureTags(tx, workspaceId, tags);
        await tx.leadTag.createMany({ data: [...map.values()].map((tagId) => ({ leadId: lead.id, tagId })), skipDuplicates: true });
      }
      await this.activity(tx, workspaceId, lead.id, existing ? 'restored' : 'created', null, actor.userId);
      return lead.id;
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'lead.create', targetType: 'lead', targetId: id, ip: actor.ip });
    return (await this.get(workspaceId, id)).lead;
  }

  async assertMember(workspaceId: string, userId: string) {
    if (!(await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } }))) throw new BadRequestException('That person is not in this workspace.');
  }

  async update(workspaceId: string, id: string, actor: Actor, input: z.infer<typeof updateLeadSchema>): Promise<LeadDto> {
    const before = await this.rowById(workspaceId, id);
    const { custom, ownerId, ...fields } = input;
    const patch: Prisma.LeadUncheckedUpdateInput = { ...fields };
    if (ownerId !== undefined) { if (ownerId) await this.assertMember(workspaceId, ownerId); patch.ownerId = ownerId ?? null; }
    const customChanged: string[] = [];
    if (custom) {
      const stored = (before.custom ?? {}) as Record<string, unknown>;
      const incoming = coerceCustom(custom, await this.customTypes(workspaceId));
      for (const [k, v] of Object.entries(incoming)) if ((stored[k] ?? null) !== v) customChanged.push(`custom.${k}`);
      const merged = { ...stored, ...incoming };
      for (const [k, v] of Object.entries(merged)) if (v === null) delete merged[k];
      patch.customFields = merged as Prisma.InputJsonObject;
    }
    const ownerChanged = ownerId !== undefined && (ownerId ?? null) !== before.ownerId;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.lead.update({ where: { id }, data: patch });
        if (input.status && input.status !== before.status) await this.activity(tx, workspaceId, id, 'status_changed', { from: before.status, to: input.status }, actor.userId);
        const changed = Object.keys(fields).filter((k) => (fields as Record<string, unknown>)[k] !== (before as unknown as Record<string, unknown>)[k] && k !== 'status');
        if (changed.length || customChanged.length || ownerChanged) await this.activity(tx, workspaceId, id, 'updated', { fields: [...changed, ...customChanged, ...(ownerChanged ? ['owner'] : [])] }, actor.userId);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Another lead already uses that email.');
      throw e;
    }
    return (await this.get(workspaceId, id)).lead;
  }

  async remove(workspaceId: string, id: string, actor: Actor) {
    await this.rowById(workspaceId, id);
    await this.prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'lead.delete', targetType: 'lead', targetId: id, ip: actor.ip });
  }

  async addNote(workspaceId: string, id: string, actor: Actor, body: string) {
    await this.rowById(workspaceId, id);
    const note = await this.prisma.$transaction(async (tx) => {
      const n = await tx.leadNote.create({ data: { workspaceId, leadId: id, authorId: actor.userId, body } });
      await this.activity(tx, workspaceId, id, 'note_added', null, actor.userId);
      return n;
    });
    return { id: note.id, body: note.body, createdAt: note.createdAt };
  }

  // ---- tags on one lead ----

  async setTags(workspaceId: string, id: string, actor: Actor, names: string[]) {
    await this.rowById(workspaceId, id);
    await this.prisma.$transaction(async (tx) => {
      const map = await this.ensureTags(tx, workspaceId, names);
      const before = await tx.leadTag.findMany({ where: { leadId: id }, include: { tag: true } });
      const want = new Set(map.values());
      const have = new Set(before.map((b) => b.tagId));
      const add = [...want].filter((t) => !have.has(t));
      const drop = before.filter((b) => !want.has(b.tagId));
      if (add.length) await tx.leadTag.createMany({ data: add.map((tagId) => ({ leadId: id, tagId })) });
      if (drop.length) await tx.leadTag.deleteMany({ where: { leadId: id, tagId: { in: drop.map((d) => d.tagId) } } });
      if (add.length || drop.length) await this.activity(tx, workspaceId, id, 'tags_changed', { added: [...map.entries()].filter(([, tid]) => add.includes(tid)).map(([n]) => n), removed: drop.map((d) => d.tag.name) }, actor.userId);
    });
    return (await this.get(workspaceId, id)).lead;
  }

  // ---- bulk (set-based SQL; never loads leads into memory) ----

  private async selection(workspaceId: string, sel: z.infer<typeof bulkActionSchema>['selection']): Promise<Prisma.Sql> {
    if ('ids' in sel) return S`SELECT l.id FROM leads l WHERE l.workspace_id = ${workspaceId}::uuid AND l.deleted_at IS NULL AND l.id = ANY(${sel.ids}::uuid[])`;
    const where = await this.where(workspaceId, { filter: sel.filter, q: sel.q, listId: sel.listId });
    return S`SELECT l.id FROM leads l WHERE ${where}`;
  }

  async bulk(workspaceId: string, actor: Actor, input: z.infer<typeof bulkActionSchema>) {
    const sel = await this.selection(workspaceId, input.selection);
    const affected = (await this.prisma.$queryRaw<{ n: number }[]>(S`SELECT count(*)::int AS n FROM (${sel}) s`))[0]!.n;
    if (affected === 0) return { affected: 0 };
    if (affected > MAX_BULK) throw new BadRequestException(`That selects ${affected.toLocaleString('en-US')} leads. Narrow it to ${MAX_BULK.toLocaleString('en-US')} or fewer.`);
    const a = input.action;
    await this.prisma.$transaction(async (tx) => {
      const log = (type: string, data: object | null) =>
        tx.$executeRaw(S`INSERT INTO lead_activities (id, workspace_id, lead_id, type, data, actor_id) SELECT gen_random_uuid(), ${workspaceId}::uuid, s.id, ${type}, ${data ? JSON.stringify(data) : null}::jsonb, ${actor.userId}::uuid FROM (${sel}) s`);
      switch (a.type) {
        case 'add_tags': {
          const map = await this.ensureTags(tx, workspaceId, a.tags);
          await tx.$executeRaw(S`INSERT INTO lead_tags (lead_id, tag_id) SELECT s.id, t.tag_id FROM (${sel}) s CROSS JOIN unnest(${[...map.values()]}::uuid[]) AS t(tag_id) ON CONFLICT DO NOTHING`);
          await log('tags_changed', { added: a.tags });
          break;
        }
        case 'remove_tags': {
          const tags = await tx.tag.findMany({ where: { workspaceId, name: { in: a.tags, mode: 'insensitive' } }, select: { id: true } });
          if (tags.length) await tx.$executeRaw(S`DELETE FROM lead_tags WHERE lead_id IN (SELECT s.id FROM (${sel}) s) AND tag_id = ANY(${tags.map((t) => t.id)}::uuid[])`);
          await log('tags_changed', { removed: a.tags });
          break;
        }
        case 'set_status':
          await log('status_changed', { to: a.status });
          await tx.$executeRaw(S`UPDATE leads SET status = ${a.status}::"LeadStatus", updated_at = now() WHERE id IN (SELECT s.id FROM (${sel}) s)`);
          break;
        case 'assign_owner':
          if (a.ownerId) await this.assertMember(workspaceId, a.ownerId);
          await tx.$executeRaw(S`UPDATE leads SET owner_id = ${a.ownerId}::uuid, updated_at = now() WHERE id IN (SELECT s.id FROM (${sel}) s)`);
          await log('updated', { fields: ['owner'] });
          break;
        case 'add_to_list': case 'remove_from_list': {
          if (!(await tx.list.findFirst({ where: { id: a.listId, workspaceId } }))) throw new NotFoundException('List not found.');
          if (a.type === 'add_to_list') await tx.$executeRaw(S`INSERT INTO list_leads (list_id, lead_id) SELECT ${a.listId}::uuid, s.id FROM (${sel}) s ON CONFLICT DO NOTHING`);
          else await tx.$executeRaw(S`DELETE FROM list_leads WHERE list_id = ${a.listId}::uuid AND lead_id IN (SELECT s.id FROM (${sel}) s)`);
          break;
        }
        case 'delete':
          await tx.$executeRaw(S`UPDATE leads SET deleted_at = now(), updated_at = now() WHERE id IN (SELECT s.id FROM (${sel}) s)`);
          break;
      }
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: `lead.bulk_${a.type}`, metadata: { affected }, ip: actor.ip });
    return { affected };
  }

  // ---- duplicates and merge ----

  /** Groups of probable duplicates (same LinkedIn URL, same phone, or same name at the same company). Email is already unique. */
  async duplicates(workspaceId: string) {
    const keys = await this.prisma.$queryRaw<{ key: string; kind: string; ids: string[] }[]>(S`
      WITH k AS (
        SELECT l.id, 'linkedin' AS kind, lower(btrim(l.linkedin_url, ' /')) AS key FROM leads l WHERE l.workspace_id = ${workspaceId}::uuid AND l.deleted_at IS NULL AND coalesce(l.linkedin_url, '') <> ''
        UNION ALL SELECT l.id, 'phone', regexp_replace(l.phone, '[^0-9+]', '', 'g') FROM leads l WHERE l.workspace_id = ${workspaceId}::uuid AND l.deleted_at IS NULL AND coalesce(l.phone, '') <> ''
        UNION ALL SELECT l.id, 'name', lower(btrim(l.first_name)) || '|' || lower(btrim(l.last_name)) || '|' || lower(btrim(l.company)) FROM leads l WHERE l.workspace_id = ${workspaceId}::uuid AND l.deleted_at IS NULL AND coalesce(l.first_name, '') <> '' AND coalesce(l.last_name, '') <> '' AND coalesce(l.company, '') <> ''
      )
      SELECT kind, key, array_agg(id) AS ids FROM k GROUP BY kind, key HAVING count(*) > 1 ORDER BY count(*) DESC LIMIT 50`);
    const allIds = [...new Set(keys.flatMap((g) => g.ids))];
    if (allIds.length === 0) return [];
    const rows = await this.prisma.$queryRaw<LeadRow[]>(S`SELECT ${LEAD_SELECT} FROM leads l WHERE l.id = ANY(${allIds}::uuid[]) ORDER BY l.created_at`);
    const dtos = new Map((await this.withTags(rows)).map((d) => [d.id, d]));
    return keys.map((g) => ({ reason: g.kind, leads: g.ids.map((i) => dtos.get(i)!).filter(Boolean) }));
  }

  /** Folds duplicates into the primary: empty fields are filled, tags/lists/notes/history move over, duplicates are deleted. */
  async merge(workspaceId: string, actor: Actor, input: z.infer<typeof mergeSchema>) {
    const { primaryId, duplicateIds } = input;
    if (duplicateIds.includes(primaryId)) throw new BadRequestException('A lead cannot be merged into itself.');
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.lead.findMany({ where: { workspaceId, id: { in: [primaryId, ...duplicateIds] }, deletedAt: null } });
      const primary = rows.find((r) => r.id === primaryId);
      const dups = rows.filter((r) => r.id !== primaryId);
      if (!primary || dups.length !== duplicateIds.length) throw new NotFoundException('One of those leads was not found.');
      const fill: Record<string, unknown> = {};
      const FIELDS = ['firstName', 'lastName', 'company', 'jobTitle', 'phone', 'website', 'linkedinUrl', 'country', 'location', 'industry', 'companySize', 'source', 'ownerId'] as const;
      for (const f of FIELDS) { if (!primary[f]) { const src = dups.find((d) => d[f]); if (src) fill[f] = src[f]; } }
      const custom = { ...Object.assign({}, ...dups.map((d) => d.customFields as object)), ...(primary.customFields as object) };
      await tx.lead.update({ where: { id: primaryId }, data: { ...fill, customFields: custom as Prisma.InputJsonObject } });
      for (const d of dups) {
        await tx.$executeRaw(S`INSERT INTO lead_tags (lead_id, tag_id) SELECT ${primaryId}::uuid, tag_id FROM lead_tags WHERE lead_id = ${d.id}::uuid ON CONFLICT DO NOTHING`);
        await tx.$executeRaw(S`INSERT INTO list_leads (list_id, lead_id) SELECT list_id, ${primaryId}::uuid FROM list_leads WHERE lead_id = ${d.id}::uuid ON CONFLICT DO NOTHING`);
        await tx.leadNote.updateMany({ where: { leadId: d.id }, data: { leadId: primaryId } });
        await tx.leadActivity.updateMany({ where: { leadId: d.id }, data: { leadId: primaryId } });
        await tx.lead.update({ where: { id: d.id }, data: { deletedAt: new Date() } });
      }
      await this.activity(tx, workspaceId, primaryId, 'merged', { emails: dups.map((d) => d.email) }, actor.userId);
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'lead.merge', targetType: 'lead', targetId: primaryId, metadata: { merged: duplicateIds.length }, ip: actor.ip });
    return (await this.get(workspaceId, primaryId)).lead;
  }
}
