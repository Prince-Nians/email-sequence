import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { acceptInviteSchema, createWorkspaceSchema, inviteSchema, updateMemberSchema, updateWorkspaceSchema } from '@niansmail/shared';
import type { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { AuthService, type ClientMeta } from '../auth/auth.service';
import { CurrentAuth, SessionGuard, type AuthedSession } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from './membership.guard';
import { WorkspacesService } from './workspaces.service';

const meta = (req: Request): ClientMeta => ({ ip: clientIp(req), userAgent: req.get('user-agent') });
const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
const ok = { data: { ok: true } };

@Controller('workspaces')
@UseGuards(SessionGuard)
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService, private readonly auth: AuthService) {}

  @Post()
  async create(@CurrentAuth() s: AuthedSession, @Body(new ZodPipe(createWorkspaceSchema)) body: z.infer<typeof createWorkspaceSchema>, @Req() req: Request) {
    await this.workspaces.create(s.userId, s.id, body, meta(req));
    return { data: await this.auth.buildMe(s.userId, null) };
  }

  @Get()
  async list(@CurrentAuth() s: AuthedSession) {
    return { data: (await this.auth.buildMe(s.userId, s.activeWorkspaceId)).workspaces };
  }

  @Get(':id')
  @UseGuards(MembershipGuard)
  async get(@Param('id', uuid) id: string) {
    return { data: await this.workspaces.get(id) };
  }

  @Patch(':id')
  @UseGuards(MembershipGuard)
  @RequirePermission('workspace:manage')
  async update(@Param('id', uuid) id: string, @CurrentAuth() s: AuthedSession, @Body(new ZodPipe(updateWorkspaceSchema)) body: z.infer<typeof updateWorkspaceSchema>, @Req() req: Request) {
    return { data: await this.workspaces.update(id, s.userId, body, meta(req)) };
  }

  @Post(':id/switch')
  @HttpCode(200)
  @UseGuards(MembershipGuard)
  async switch(@Param('id', uuid) id: string, @CurrentAuth() s: AuthedSession) {
    await this.workspaces.switchTo(s.id, id);
    return { data: await this.auth.buildMe(s.userId, id) };
  }

  @Get(':id/members')
  @UseGuards(MembershipGuard)
  async members(@Param('id', uuid) id: string) {
    return { data: await this.workspaces.members(id) };
  }

  @Patch(':id/members/:userId')
  @UseGuards(MembershipGuard)
  @RequirePermission('members:manage')
  async changeRole(@Param('id', uuid) id: string, @Param('userId', uuid) userId: string, @Req() req: MemberRequest, @Body(new ZodPipe(updateMemberSchema)) body: z.infer<typeof updateMemberSchema>) {
    await this.workspaces.changeRole(id, { id: req.auth.userId, role: req.membership.role }, userId, body.role, meta(req));
    return ok;
  }

  @Delete(':id/members/:userId')
  @UseGuards(MembershipGuard)
  async remove(@Param('id', uuid) id: string, @Param('userId', uuid) userId: string, @Req() req: MemberRequest) {
    await this.workspaces.removeMember(id, { id: req.auth.userId, role: req.membership.role }, userId, meta(req));
    return ok;
  }

  @Get(':id/invitations')
  @UseGuards(MembershipGuard)
  @RequirePermission('members:manage')
  async invitations(@Param('id', uuid) id: string) {
    return { data: await this.workspaces.invitations(id) };
  }

  @Post(':id/invitations')
  @UseGuards(MembershipGuard)
  @RequirePermission('members:manage')
  async invite(@Param('id', uuid) id: string, @CurrentAuth() s: AuthedSession, @Body(new ZodPipe(inviteSchema)) body: z.infer<typeof inviteSchema>, @Req() req: Request) {
    return { data: await this.workspaces.invite(id, s.userId, body.email, body.role, meta(req)) };
  }

  @Delete(':id/invitations/:invitationId')
  @UseGuards(MembershipGuard)
  @RequirePermission('members:manage')
  async revoke(@Param('id', uuid) id: string, @Param('invitationId', uuid) invitationId: string, @CurrentAuth() s: AuthedSession, @Req() req: Request) {
    await this.workspaces.revokeInvitation(id, s.userId, invitationId, meta(req));
    return ok;
  }
}

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get('preview')
  async preview(@Query('token') token: string) {
    return { data: await this.workspaces.previewInvitation(String(token ?? '')) };
  }

  @Post('accept')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async accept(@CurrentAuth() s: AuthedSession, @Body(new ZodPipe(acceptInviteSchema)) body: z.infer<typeof acceptInviteSchema>, @Req() req: Request) {
    return { data: await this.workspaces.acceptInvitation(s.userId, s.id, body.token, meta(req)) };
  }
}
