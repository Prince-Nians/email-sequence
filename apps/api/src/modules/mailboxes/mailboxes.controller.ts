import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { connectMailboxSchema, mailboxConnectionSchema, mailboxCredentialsSchema, sendTestSchema, updateMailboxSchema } from '@niansmail/shared';
import type { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionGuard } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { MailboxesService, type Actor } from './mailboxes.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const actor = (req: Request & { auth: { userId: string } }): Actor => ({ userId: req.auth.userId, ip: clientIp(req) });

/** Reading a mailbox needs campaign:read (every role); anything that connects, changes or removes one needs mailbox:manage. */
@Controller('workspaces/:id/mailboxes')
@UseGuards(SessionGuard, MembershipGuard)
export class MailboxesController {
  constructor(private readonly mailboxes: MailboxesService) {}

  @Get() @RequirePermission('campaign:read')
  async list(@Param('id', uuid) id: string) { return { data: await this.mailboxes.list(id) }; }

  // Fixed path first, so "test" is never read as a mailbox id.
  @Post('test') @HttpCode(200) @RequirePermission('mailbox:manage')
  async test(@Param('id', uuid) id: string, @Body(new ZodPipe(mailboxConnectionSchema)) body: z.infer<typeof mailboxConnectionSchema>, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.test(id, actor(req), body) };
  }

  @Post() @RequirePermission('mailbox:manage')
  async create(@Param('id', uuid) id: string, @Body(new ZodPipe(connectMailboxSchema)) body: z.infer<typeof connectMailboxSchema>, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.create(id, actor(req), body) };
  }

  @Get(':mid') @RequirePermission('campaign:read')
  async read(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string) { return { data: await this.mailboxes.get(id, mid) }; }

  @Patch(':mid') @RequirePermission('mailbox:manage')
  async update(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Body(new ZodPipe(updateMailboxSchema)) body: z.infer<typeof updateMailboxSchema>, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.update(id, actor(req), mid, body) };
  }

  @Post(':mid/test') @HttpCode(200) @RequirePermission('mailbox:manage')
  async recheck(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.recheck(id, actor(req), mid) };
  }

  /** Sending needs campaign:write (members and above); a viewer can read mailboxes but not send from them. */
  @Post(':mid/send-test') @HttpCode(200) @RequirePermission('campaign:write')
  async sendTest(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Body(new ZodPipe(sendTestSchema)) body: z.infer<typeof sendTestSchema>, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.sendTest(id, actor(req), mid, body) };
  }

  @Post(':mid/pause') @HttpCode(200) @RequirePermission('mailbox:manage')
  async pause(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Req() req: MemberRequest) { return { data: await this.mailboxes.setPaused(id, actor(req), mid, true) }; }

  @Post(':mid/resume') @HttpCode(200) @RequirePermission('mailbox:manage')
  async resume(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Req() req: MemberRequest) { return { data: await this.mailboxes.setPaused(id, actor(req), mid, false) }; }

  @Put(':mid/credentials') @HttpCode(200) @RequirePermission('mailbox:manage')
  async credentials(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Body(new ZodPipe(mailboxCredentialsSchema)) body: z.infer<typeof mailboxCredentialsSchema>, @Req() req: MemberRequest) {
    return { data: await this.mailboxes.setPassword(id, actor(req), mid, body.password) };
  }

  @Delete(':mid') @HttpCode(200) @RequirePermission('mailbox:manage')
  async remove(@Param('id', uuid) id: string, @Param('mid', uuid) mid: string, @Req() req: MemberRequest) {
    await this.mailboxes.remove(id, actor(req), mid);
    return { data: { ok: true } };
  }
}
