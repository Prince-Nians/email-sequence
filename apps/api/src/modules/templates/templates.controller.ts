import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { addStartersSchema, emailTemplateSchema } from '@niansmail/shared';
import type { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionGuard } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { TemplatesService, type Actor } from './templates.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const actor = (req: Request & { auth: { userId: string } }): Actor => ({ userId: req.auth.userId, ip: clientIp(req) });

/** Reading needs campaign:read (every role); creating, changing and deleting need campaign:write (members and above). */
@Controller('workspaces/:id/templates')
@UseGuards(SessionGuard, MembershipGuard)
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get() @RequirePermission('campaign:read')
  async list(@Param('id', uuid) id: string) { return { data: await this.templates.list(id) }; }

  @Post() @RequirePermission('campaign:write')
  async create(@Param('id', uuid) id: string, @Body(new ZodPipe(emailTemplateSchema)) body: z.infer<typeof emailTemplateSchema>, @Req() req: MemberRequest) {
    return { data: await this.templates.create(id, actor(req), body) };
  }

  // Fixed path first, so "starters" is never read as a template id.
  @Post('starters') @HttpCode(200) @RequirePermission('campaign:write')
  async starters(@Param('id', uuid) id: string, @Body(new ZodPipe(addStartersSchema)) body: z.infer<typeof addStartersSchema>, @Req() req: MemberRequest) {
    return { data: await this.templates.addStarters(id, actor(req), body.ids) };
  }

  @Get(':tid') @RequirePermission('campaign:read')
  async read(@Param('id', uuid) id: string, @Param('tid', uuid) tid: string) { return { data: await this.templates.get(id, tid) }; }

  @Put(':tid') @HttpCode(200) @RequirePermission('campaign:write')
  async update(@Param('id', uuid) id: string, @Param('tid', uuid) tid: string, @Body(new ZodPipe(emailTemplateSchema)) body: z.infer<typeof emailTemplateSchema>) {
    return { data: await this.templates.update(id, tid, body) };
  }

  @Delete(':tid') @HttpCode(200) @RequirePermission('campaign:write')
  async remove(@Param('id', uuid) id: string, @Param('tid', uuid) tid: string, @Req() req: MemberRequest) {
    await this.templates.remove(id, actor(req), tid);
    return { data: { ok: true } };
  }
}
