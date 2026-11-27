import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  bulkActionSchema, createLeadSchema, customFieldSchema, importBatchSchema, importOptionsSchema, listNameSchema, mergeSchema, noteSchema, segmentSchema,
  tagNameSchema, updateLeadSchema,
} from '@niansmail/shared';
import { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionGuard } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { LeadMetaService } from './lead-meta.service';
import { LeadsExportService } from './leads-export.service';
import { LeadsService, type Actor, type ListQuery } from './leads.service';
import { ImportsService } from './imports.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const actor = (req: Request & { auth: { userId: string } }): Actor => ({ userId: req.auth.userId, ip: clientIp(req) });
const ok = { data: { ok: true } };

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(400).optional(),
  sort: z.enum(['createdAt', 'lastActivity', 'email', 'name', 'company']).default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  q: z.string().max(200).optional(),
  filter: z.string().max(20_000).optional(),
  listId: z.string().uuid().optional(),
  segmentId: z.string().uuid().optional(),
  total: z.enum(['0', '1']).default('0'),
});
function parseQuery(raw: unknown): ListQuery {
  const q = listQuerySchema.parse(raw);
  let filter: unknown;
  if (q.filter) { try { filter = JSON.parse(q.filter); } catch { throw new BadRequestException('The filter is not valid JSON.'); } }
  return { limit: q.limit, cursor: q.cursor, sort: q.sort, dir: q.dir, q: q.q, filter, listId: q.listId, segmentId: q.segmentId, withTotal: q.total === '1' };
}

@Controller('workspaces/:id')
@UseGuards(SessionGuard, MembershipGuard)
export class LeadsController {
  constructor(private readonly leads: LeadsService, private readonly meta: LeadMetaService, private readonly exporter: LeadsExportService, private readonly imports: ImportsService) {}

  // ---- leads (fixed paths first, then :leadId) ----
  @Get('leads') @RequirePermission('lead:read')
  async list(@Param('id', uuid) id: string, @Query() query: unknown) {
    const r = await this.leads.list(id, parseQuery(query));
    return { data: r.data, meta: { nextCursor: r.nextCursor, ...(r.total !== undefined ? { total: r.total } : {}) } };
  }
  @Get('leads/count') @RequirePermission('lead:read')
  async count(@Param('id', uuid) id: string, @Query() query: unknown) {
    const q = parseQuery(query);
    return { data: { total: await this.leads.count(id, q) } };
  }
  @Get('leads/export') @RequirePermission('lead:export')
  async export(@Param('id', uuid) id: string, @Query() query: unknown, @Req() req: MemberRequest, @Res() res: Response) {
    const q = parseQuery(query);
    await this.exporter.stream(id, actor(req), { q: q.q, filter: q.filter, listId: q.listId, segmentId: q.segmentId }, res);
  }
  @Get('leads/duplicates') @RequirePermission('lead:read')
  async duplicates(@Param('id', uuid) id: string) { return { data: await this.leads.duplicates(id) }; }
  @Post('leads/merge') @HttpCode(200) @RequirePermission('lead:write')
  async merge(@Param('id', uuid) id: string, @Body(new ZodPipe(mergeSchema)) body: z.infer<typeof mergeSchema>, @Req() req: MemberRequest) {
    return { data: await this.leads.merge(id, actor(req), body) };
  }
  @Post('leads/bulk') @HttpCode(200) @RequirePermission('lead:write')
  async bulk(@Param('id', uuid) id: string, @Body(new ZodPipe(bulkActionSchema)) body: z.infer<typeof bulkActionSchema>, @Req() req: MemberRequest) {
    return { data: await this.leads.bulk(id, actor(req), body) };
  }
  @Post('leads') @RequirePermission('lead:write')
  async create(@Param('id', uuid) id: string, @Body(new ZodPipe(createLeadSchema)) body: z.infer<typeof createLeadSchema>, @Req() req: MemberRequest) {
    return { data: await this.leads.create(id, actor(req), body) };
  }
  @Get('leads/:leadId') @RequirePermission('lead:read')
  async get(@Param('id', uuid) id: string, @Param('leadId', uuid) leadId: string) { return { data: await this.leads.get(id, leadId) }; }
  @Patch('leads/:leadId') @RequirePermission('lead:write')
  async update(@Param('id', uuid) id: string, @Param('leadId', uuid) leadId: string, @Body(new ZodPipe(updateLeadSchema)) body: z.infer<typeof updateLeadSchema>, @Req() req: MemberRequest) {
    return { data: await this.leads.update(id, leadId, actor(req), body) };
  }
  @Delete('leads/:leadId') @RequirePermission('lead:write')
  async remove(@Param('id', uuid) id: string, @Param('leadId', uuid) leadId: string, @Req() req: MemberRequest) { await this.leads.remove(id, leadId, actor(req)); return ok; }
  @Put('leads/:leadId/tags') @RequirePermission('lead:write')
  async setTags(@Param('id', uuid) id: string, @Param('leadId', uuid) leadId: string, @Body(new ZodPipe(z.object({ tags: z.array(tagNameSchema).max(50) }))) body: { tags: string[] }, @Req() req: MemberRequest) {
    return { data: await this.leads.setTags(id, leadId, actor(req), body.tags) };
  }
  @Post('leads/:leadId/notes') @RequirePermission('lead:write')
  async addNote(@Param('id', uuid) id: string, @Param('leadId', uuid) leadId: string, @Body(new ZodPipe(noteSchema)) body: z.infer<typeof noteSchema>, @Req() req: MemberRequest) {
    return { data: await this.leads.addNote(id, leadId, actor(req), body.body) };
  }

  // ---- tags ----
  @Get('tags') @RequirePermission('lead:read')
  async tags(@Param('id', uuid) id: string) { return { data: await this.meta.tags(id) }; }
  @Delete('tags/:tagId') @RequirePermission('lead:write')
  async deleteTag(@Param('id', uuid) id: string, @Param('tagId', uuid) tagId: string) { await this.meta.deleteTag(id, tagId); return ok; }

  // ---- lists ----
  @Get('lists') @RequirePermission('lead:read')
  async lists(@Param('id', uuid) id: string) { return { data: await this.meta.lists(id) }; }
  @Post('lists') @RequirePermission('lead:write')
  async createList(@Param('id', uuid) id: string, @Body(new ZodPipe(z.object({ name: listNameSchema }))) body: { name: string }, @Req() req: MemberRequest) { return { data: await this.meta.createList(id, actor(req), body.name) }; }
  @Patch('lists/:listId') @RequirePermission('lead:write')
  async renameList(@Param('id', uuid) id: string, @Param('listId', uuid) listId: string, @Body(new ZodPipe(z.object({ name: listNameSchema }))) body: { name: string }) { await this.meta.renameList(id, listId, body.name); return ok; }
  @Delete('lists/:listId') @RequirePermission('lead:write')
  async deleteList(@Param('id', uuid) id: string, @Param('listId', uuid) listId: string) { await this.meta.deleteList(id, listId); return ok; }

  // ---- segments ----
  @Get('segments') @RequirePermission('lead:read')
  async segments(@Param('id', uuid) id: string) { return { data: await this.meta.segments(id) }; }
  @Post('segments') @RequirePermission('lead:write')
  async createSegment(@Param('id', uuid) id: string, @Body(new ZodPipe(segmentSchema)) body: z.infer<typeof segmentSchema>, @Req() req: MemberRequest) { return { data: await this.meta.createSegment(id, actor(req), body.name, body.filter) }; }
  @Patch('segments/:segmentId') @RequirePermission('lead:write')
  async updateSegment(@Param('id', uuid) id: string, @Param('segmentId', uuid) segmentId: string, @Body(new ZodPipe(segmentSchema)) body: z.infer<typeof segmentSchema>) { await this.meta.updateSegment(id, segmentId, body.name, body.filter); return ok; }
  @Delete('segments/:segmentId') @RequirePermission('lead:write')
  async deleteSegment(@Param('id', uuid) id: string, @Param('segmentId', uuid) segmentId: string) { await this.meta.deleteSegment(id, segmentId); return ok; }

  // ---- custom fields (shape the workspace's data, so owners and admins only) ----
  @Get('custom-fields') @RequirePermission('lead:read')
  async customFields(@Param('id', uuid) id: string) { return { data: await this.meta.customFields(id) }; }
  @Post('custom-fields') @RequirePermission('workspace:manage')
  async createCustomField(@Param('id', uuid) id: string, @Body(new ZodPipe(customFieldSchema)) body: z.infer<typeof customFieldSchema>, @Req() req: MemberRequest) { return { data: await this.meta.createCustomField(id, actor(req), body) }; }
  @Delete('custom-fields/:key') @RequirePermission('workspace:manage')
  async deleteCustomField(@Param('id', uuid) id: string, @Param('key') key: string, @Req() req: MemberRequest) { await this.meta.deleteCustomField(id, key, actor(req)); return ok; }

  // ---- imports ----
  @Get('imports') @RequirePermission('lead:write')
  async importHistory(@Param('id', uuid) id: string) { return { data: await this.imports.list(id) }; }
  @Post('imports') @RequirePermission('lead:write')
  async startImport(@Param('id', uuid) id: string, @Body(new ZodPipe(importOptionsSchema)) body: z.infer<typeof importOptionsSchema>, @Req() req: MemberRequest) { return { data: await this.imports.start(id, actor(req), body) }; }
  @Post('imports/:importId/batches') @HttpCode(200) @RequirePermission('lead:write')
  async importBatch(@Param('id', uuid) id: string, @Param('importId', uuid) importId: string, @Body(new ZodPipe(importBatchSchema)) body: z.infer<typeof importBatchSchema>, @Req() req: MemberRequest) { return { data: await this.imports.batch(id, importId, actor(req), body) }; }
  @Post('imports/:importId/complete') @HttpCode(200) @RequirePermission('lead:write')
  async completeImport(@Param('id', uuid) id: string, @Param('importId', uuid) importId: string, @Req() req: MemberRequest) { return { data: await this.imports.finish(id, importId, actor(req)) }; }
  @Get('imports/:importId') @RequirePermission('lead:write')
  async getImport(@Param('id', uuid) id: string, @Param('importId', uuid) importId: string) { return { data: await this.imports.get(id, importId) }; }
}
