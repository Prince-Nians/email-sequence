import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { customFieldSchema } from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';
import { compileFilter } from './filter-compiler';
import { LeadsService, type Actor } from './leads.service';

const S = Prisma.sql;
const dup = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Tags, lists, segments and custom field definitions. Every query is scoped to the workspace. */
@Injectable()
export class LeadMetaService {
  constructor(private readonly prisma: PrismaService, private readonly leads: LeadsService, private readonly audit: AuditService) {}

  // ---- tags ----
  tags(workspaceId: string) {
    return this.prisma.$queryRaw<{ id: string; name: string; count: number }[]>(S`
      SELECT t.id, t.name, count(l.id)::int AS count FROM tags t
      LEFT JOIN lead_tags lt ON lt.tag_id = t.id LEFT JOIN leads l ON l.id = lt.lead_id AND l.deleted_at IS NULL
      WHERE t.workspace_id = ${workspaceId}::uuid GROUP BY t.id ORDER BY lower(t.name)`);
  }
  async deleteTag(workspaceId: string, id: string) {
    const r = await this.prisma.tag.deleteMany({ where: { id, workspaceId } });
    if (r.count === 0) throw new NotFoundException('Tag not found.');
  }

  /** Names are unique ignoring case ("Q4 targets" and "q4 targets" would look identical in the UI). */
  private async assertNameFree(kind: 'list' | 'segment', workspaceId: string, name: string, exceptId?: string) {
    const where = { workspaceId, name: { equals: name, mode: 'insensitive' as const }, ...(exceptId ? { id: { not: exceptId } } : {}) };
    const clash = kind === 'list' ? await this.prisma.list.findFirst({ where, select: { id: true } }) : await this.prisma.segment.findFirst({ where, select: { id: true } });
    if (clash) throw new ConflictException(`A ${kind} with that name already exists.`);
  }

  // ---- lists ----
  lists(workspaceId: string) {
    return this.prisma.$queryRaw<{ id: string; name: string; count: number; createdAt: Date }[]>(S`
      SELECT x.id, x.name, x.created_at AS "createdAt", count(l.id)::int AS count FROM lists x
      LEFT JOIN list_leads ll ON ll.list_id = x.id LEFT JOIN leads l ON l.id = ll.lead_id AND l.deleted_at IS NULL
      WHERE x.workspace_id = ${workspaceId}::uuid GROUP BY x.id ORDER BY lower(x.name)`);
  }
  async createList(workspaceId: string, actor: Actor, name: string) {
    await this.assertNameFree('list', workspaceId, name);
    try { return await this.prisma.list.create({ data: { workspaceId, name, createdBy: actor.userId }, select: { id: true, name: true } }); }
    catch (e) { if (dup(e)) throw new ConflictException('A list with that name already exists.'); throw e; }
  }
  async renameList(workspaceId: string, id: string, name: string) {
    await this.assertNameFree('list', workspaceId, name, id);
    try {
      const r = await this.prisma.list.updateMany({ where: { id, workspaceId }, data: { name } });
      if (r.count === 0) throw new NotFoundException('List not found.');
    } catch (e) { if (dup(e)) throw new ConflictException('A list with that name already exists.'); throw e; }
  }
  async deleteList(workspaceId: string, id: string) {
    const r = await this.prisma.list.deleteMany({ where: { id, workspaceId } });
    if (r.count === 0) throw new NotFoundException('List not found.');
  }

  // ---- segments (saved filters) ----
  async segments(workspaceId: string) {
    const segs = await this.prisma.segment.findMany({ where: { workspaceId }, orderBy: { name: 'asc' } });
    return Promise.all(segs.map(async (s) => ({ id: s.id, name: s.name, filter: s.filter, count: await this.leads.count(workspaceId, { segmentId: s.id }) })));
  }
  private async validateFilter(workspaceId: string, filter: unknown) {
    compileFilter(filter, { customTypes: await this.leads.customTypes(workspaceId) }); // throws 400 with a readable message
  }
  async createSegment(workspaceId: string, actor: Actor, name: string, filter: unknown) {
    await this.validateFilter(workspaceId, filter);
    await this.assertNameFree('segment', workspaceId, name);
    try { return await this.prisma.segment.create({ data: { workspaceId, name, filter: filter as Prisma.InputJsonValue, createdBy: actor.userId }, select: { id: true, name: true } }); }
    catch (e) { if (dup(e)) throw new ConflictException('A segment with that name already exists.'); throw e; }
  }
  async updateSegment(workspaceId: string, id: string, name: string, filter: unknown) {
    await this.validateFilter(workspaceId, filter);
    await this.assertNameFree('segment', workspaceId, name, id);
    try {
      const r = await this.prisma.segment.updateMany({ where: { id, workspaceId }, data: { name, filter: filter as Prisma.InputJsonValue } });
      if (r.count === 0) throw new NotFoundException('Segment not found.');
    } catch (e) { if (dup(e)) throw new ConflictException('A segment with that name already exists.'); throw e; }
  }
  async deleteSegment(workspaceId: string, id: string) {
    const r = await this.prisma.segment.deleteMany({ where: { id, workspaceId } });
    if (r.count === 0) throw new NotFoundException('Segment not found.');
  }

  // ---- custom fields ----
  customFields(workspaceId: string) {
    return this.prisma.customFieldDef.findMany({ where: { workspaceId }, orderBy: { label: 'asc' }, select: { id: true, key: true, label: true, type: true } });
  }
  async createCustomField(workspaceId: string, actor: Actor, input: z.infer<typeof customFieldSchema>) {
    try {
      const f = await this.prisma.customFieldDef.create({ data: { workspaceId, ...input }, select: { id: true, key: true, label: true, type: true } });
      await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'custom_field.create', targetType: 'custom_field', targetId: f.id, metadata: { key: input.key }, ip: actor.ip });
      return f;
    } catch (e) { if (dup(e)) throw new ConflictException('A custom field with that key already exists.'); throw e; }
  }
  /** Deleting a field also removes its stored values, so nothing orphaned stays behind. */
  async deleteCustomField(workspaceId: string, key: string, actor: Actor) {
    const r = await this.prisma.customFieldDef.deleteMany({ where: { workspaceId, key } });
    if (r.count === 0) throw new NotFoundException('Custom field not found.');
    await this.prisma.$executeRaw(S`UPDATE leads SET custom_fields = custom_fields - ${key}::text WHERE workspace_id = ${workspaceId}::uuid`);
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'custom_field.delete', targetType: 'custom_field', metadata: { key }, ip: actor.ip });
  }
}
