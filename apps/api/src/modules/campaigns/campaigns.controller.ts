import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { saveCampaignSchema } from '@niansmail/shared';
import type { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionGuard } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { CampaignsService, type Actor } from './campaigns.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const actor = (req: Request & { auth: { userId: string } }): Actor => ({ userId: req.auth.userId, ip: clientIp(req) });

/** Reading needs campaign:read (every role); saving and deleting need campaign:write (members and above). */
@Controller('workspaces/:id/campaigns')
@UseGuards(SessionGuard, MembershipGuard)
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get() @RequirePermission('campaign:read')
  async list(@Param('id', uuid) id: string) { return { data: await this.campaigns.list(id) }; }

  @Post() @RequirePermission('campaign:write')
  async create(@Param('id', uuid) id: string, @Body(new ZodPipe(saveCampaignSchema)) body: z.infer<typeof saveCampaignSchema>, @Req() req: MemberRequest) {
    return { data: await this.campaigns.create(id, actor(req), body) };
  }

  @Get(':cid') @RequirePermission('campaign:read')
  async read(@Param('id', uuid) id: string, @Param('cid', uuid) cid: string) { return { data: await this.campaigns.get(id, cid) }; }

  @Put(':cid') @HttpCode(200) @RequirePermission('campaign:write')
  async update(@Param('id', uuid) id: string, @Param('cid', uuid) cid: string, @Body(new ZodPipe(saveCampaignSchema)) body: z.infer<typeof saveCampaignSchema>, @Req() req: MemberRequest) {
    return { data: await this.campaigns.update(id, actor(req), cid, body) };
  }

  @Delete(':cid') @HttpCode(200) @RequirePermission('campaign:write')
  async remove(@Param('id', uuid) id: string, @Param('cid', uuid) cid: string, @Req() req: MemberRequest) {
    await this.campaigns.remove(id, actor(req), cid);
    return { data: { ok: true } };
  }
}
