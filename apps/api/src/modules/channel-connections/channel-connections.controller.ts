import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, PipeTransform, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { isConnectionChannel, myoperatorConnectSchema, twilioConnectSchema, whatsappTestSchema, type ConnectionChannel } from '@niansmail/shared';
import type { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionGuard } from '../auth/session.guard';
import type { Actor } from '../mailboxes/mailboxes.service';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { ChannelConnectionsService } from './channel-connections.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
class ChannelPipe implements PipeTransform<string, ConnectionChannel> {
  transform(v: string): ConnectionChannel {
    if (!isConnectionChannel(v)) throw new NotFoundException('Unknown channel.');
    return v;
  }
}
const channelPipe = new ChannelPipe();
const actor = (req: Request & { auth: { userId: string } }): Actor => ({ userId: req.auth.userId, ip: clientIp(req) });

/** Anyone who can see campaigns can see whether a channel is connected; connecting or removing one needs integrations:manage (admins and owners). */
@Controller('workspaces/:id/channels')
@UseGuards(SessionGuard, MembershipGuard)
export class ChannelConnectionsController {
  constructor(private readonly channels: ChannelConnectionsService) {}

  @Get() @RequirePermission('campaign:read')
  async list(@Param('id', uuid) id: string) { return { data: await this.channels.list(id) }; }

  @Put('sms') @HttpCode(200) @RequirePermission('integrations:manage')
  async connectSms(@Param('id', uuid) id: string, @Body(new ZodPipe(twilioConnectSchema)) body: z.infer<typeof twilioConnectSchema>, @Req() req: MemberRequest) {
    return { data: await this.channels.connectSms(id, actor(req), body) };
  }

  @Put('whatsapp') @HttpCode(200) @RequirePermission('integrations:manage')
  async connectWhatsApp(@Param('id', uuid) id: string, @Body(new ZodPipe(myoperatorConnectSchema)) body: z.infer<typeof myoperatorConnectSchema>, @Req() req: MemberRequest) {
    return { data: await this.channels.connectWhatsApp(id, actor(req), body) };
  }

  /** The approved templates on the connected MyOperator account. Members who build campaigns need to choose one. */
  @Get('whatsapp/templates') @RequirePermission('campaign:write')
  async whatsappTemplates(@Param('id', uuid) id: string, @Req() req: MemberRequest) { return { data: await this.channels.whatsappTemplates(id, actor(req)) }; }

  /** Sends one real WhatsApp message to one number. It costs a message and reaches a phone, so it is for admins and owners. */
  @Post('whatsapp/test') @HttpCode(200) @RequirePermission('integrations:manage')
  async whatsappTest(@Param('id', uuid) id: string, @Body(new ZodPipe(whatsappTestSchema)) body: z.infer<typeof whatsappTestSchema>, @Req() req: MemberRequest) {
    return { data: await this.channels.whatsappTest(id, actor(req), body) };
  }

  @Post(':channel/check') @HttpCode(200) @RequirePermission('integrations:manage')
  async check(@Param('id', uuid) id: string, @Param('channel', channelPipe) channel: ConnectionChannel, @Req() req: MemberRequest) {
    return { data: await this.channels.recheck(id, actor(req), channel) };
  }

  @Delete(':channel') @HttpCode(200) @RequirePermission('integrations:manage')
  async remove(@Param('id', uuid) id: string, @Param('channel', channelPipe) channel: ConnectionChannel, @Req() req: MemberRequest) {
    await this.channels.remove(id, actor(req), channel);
    return { data: { ok: true } };
  }
}
