import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import type { z } from 'zod';
import type { createWorkspaceSchema, updateWorkspaceSchema } from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { loadConfig, primaryWebOrigin } from '../../common/config';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { randomToken, sha256 } from '../../common/tokens';
import { AuthService, type ClientMeta } from '../auth/auth.service';
import { Mailer, mailErrorSummary } from '../mail/mailer';

const DAY = 86_400_000;
const MAX_OWNED = 10;
const MAX_PENDING_INVITES = 50;

/** Names are user-controlled and end up in email subjects: strip control characters and newlines. */
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace';

@Injectable()
export class WorkspacesService {
  private readonly logger = new Logger(WorkspacesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly mailer: Mailer,
    private readonly limiter: RateLimiter,
  ) {}

  async create(userId: string, sessionId: string, input: z.infer<typeof createWorkspaceSchema>, meta: ClientMeta) {
    const owned = await this.prisma.workspaceMember.count({ where: { userId, role: 'owner' } });
    if (owned >= MAX_OWNED) throw new ConflictException(`You can own up to ${MAX_OWNED} workspaces.`);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const ws = await this.prisma.$transaction(async (tx) => {
          const w = await tx.workspace.create({ data: { name: input.name, slug: `${slugify(input.name)}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`, timezone: input.timezone, onboarding: input.onboarding ?? undefined, createdBy: userId } });
          await tx.workspaceMember.create({ data: { workspaceId: w.id, userId, role: 'owner' } });
          await tx.session.update({ where: { id: sessionId }, data: { activeWorkspaceId: w.id } });
          return w;
        });
        await this.audit.log({ workspaceId: ws.id, actorUserId: userId, action: 'workspace.create', targetType: 'workspace', targetId: ws.id, ip: meta.ip });
        return ws;
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    throw new ConflictException('Could not create the workspace. Try again.');
  }

  async switchTo(sessionId: string, workspaceId: string) {
    await this.prisma.session.update({ where: { id: sessionId }, data: { activeWorkspaceId: workspaceId } });
  }

  async get(workspaceId: string) {
    return this.prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { id: true, name: true, slug: true, timezone: true, createdAt: true } });
  }

  async update(workspaceId: string, userId: string, input: z.infer<typeof updateWorkspaceSchema>, meta: ClientMeta) {
    const ws = await this.prisma.workspace.update({ where: { id: workspaceId }, data: input, select: { id: true, name: true, slug: true, timezone: true, createdAt: true } });
    await this.audit.log({ workspaceId, actorUserId: userId, action: 'workspace.update', targetType: 'workspace', targetId: workspaceId, metadata: input, ip: meta.ip });
    return ws;
  }

  // ---- members ----

  async members(workspaceId: string) {
    const rows = await this.prisma.workspaceMember.findMany({ where: { workspaceId }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'asc' } });
    return rows.map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role, joinedAt: m.createdAt }));
  }

  /**
   * Counts owners while holding a row lock on them, so two concurrent demotions/removals serialize and the
   * second one sees the first one's result. (A plain count under READ COMMITTED lets both pass and leaves zero owners.)
   */
  private async ownerCount(tx: Prisma.TransactionClient, workspaceId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM workspace_members WHERE workspace_id = ${workspaceId}::uuid AND role = 'owner' FOR UPDATE`;
    return rows.length;
  }

  async changeRole(workspaceId: string, actor: { id: string; role: Role }, targetUserId: string, role: Role, meta: ClientMeta) {
    await this.prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: targetUserId } } });
      if (!target) throw new NotFoundException('Member not found.');
      if (actor.role !== 'owner' && (role === 'owner' || target.role === 'owner')) throw new ForbiddenException('Only an owner can change ownership.');
      if (target.role === 'owner' && role !== 'owner' && (await this.ownerCount(tx, workspaceId)) <= 1) throw new ConflictException('A workspace needs at least one owner. Make someone else an owner first.');
      await tx.workspaceMember.update({ where: { id: target.id }, data: { role } });
    });
    await this.audit.log({ workspaceId, actorUserId: actor.id, action: 'member.role_change', targetType: 'user', targetId: targetUserId, metadata: { role }, ip: meta.ip });
  }

  async removeMember(workspaceId: string, actor: { id: string; role: Role }, targetUserId: string, meta: ClientMeta) {
    const self = actor.id === targetUserId;
    await this.prisma.$transaction(async (tx) => {
      const target = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: targetUserId } } });
      if (!target) throw new NotFoundException('Member not found.');
      if (!self) {
        if (actor.role !== 'owner' && actor.role !== 'admin') throw new ForbiddenException('You do not have permission to do this.');
        if (actor.role !== 'owner' && target.role === 'owner') throw new ForbiddenException('Only an owner can remove an owner.');
      }
      if (target.role === 'owner' && (await this.ownerCount(tx, workspaceId)) <= 1) throw new ConflictException('A workspace needs at least one owner. Make someone else an owner first.');
      await tx.workspaceMember.delete({ where: { id: target.id } });
      await tx.session.updateMany({ where: { userId: targetUserId, activeWorkspaceId: workspaceId }, data: { activeWorkspaceId: null } });
    });
    await this.audit.log({ workspaceId, actorUserId: actor.id, action: self ? 'member.leave' : 'member.remove', targetType: 'user', targetId: targetUserId, ip: meta.ip });
  }

  // ---- invitations ----

  async invitations(workspaceId: string) {
    const rows = await this.prisma.invitation.findMany({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    return rows.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt, createdAt: i.createdAt }));
  }

  async invite(workspaceId: string, actorId: string, email: string, role: Role, meta: ClientMeta) {
    this.limiter.check(`invite:${actorId}`, 30, 3_600_000);
    const existing = await this.prisma.workspaceMember.findFirst({ where: { workspaceId, user: { email } } });
    if (existing) throw new ConflictException('That person is already in this workspace.');
    const pending = await this.prisma.invitation.count({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
    if (pending >= MAX_PENDING_INVITES) throw new ConflictException('Too many pending invitations. Revoke some first.');
    const [ws, inviter] = await Promise.all([this.prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } }), this.prisma.user.findUniqueOrThrow({ where: { id: actorId } })]);
    if (!inviter.emailVerifiedAt) throw new ForbiddenException('Verify your email before inviting people.');
    const token = randomToken();
    const invitation = await this.prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({ where: { workspaceId, email, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      return tx.invitation.create({ data: { workspaceId, email, role, tokenHash: sha256(token), invitedBy: actorId, expiresAt: new Date(Date.now() + 7 * DAY) } });
    });
    const link = `${primaryWebOrigin(loadConfig())}/invite?token=${token}`;
    try {
      await this.mailer.send({ to: email, subject: `${clean(inviter.name)} invited you to ${clean(ws.name)} on NiansMail`, text: `${clean(inviter.name)} invited you to join ${clean(ws.name)} as ${role}.\n\nAccept the invitation:\n${link}\n\nThis link works for 7 days.` });
    } catch (err) {
      // Do not leave a pending invitation nobody was told about.
      await this.prisma.invitation.update({ where: { id: invitation.id }, data: { revokedAt: new Date() } });
      this.logger.error(mailErrorSummary(err), 'Failed to send invitation email');
      throw new ServiceUnavailableException('We could not send the invitation email right now, so no invitation was created. Try again in a few minutes.');
    }
    await this.audit.log({ workspaceId, actorUserId: actorId, action: 'invitation.create', targetType: 'invitation', targetId: invitation.id, metadata: { email, role }, ip: meta.ip });
    return { id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt, createdAt: invitation.createdAt };
  }

  async revokeInvitation(workspaceId: string, actorId: string, invitationId: string, meta: ClientMeta) {
    const r = await this.prisma.invitation.updateMany({ where: { id: invitationId, workspaceId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (r.count === 0) throw new NotFoundException('Invitation not found.');
    await this.audit.log({ workspaceId, actorUserId: actorId, action: 'invitation.revoke', targetType: 'invitation', targetId: invitationId, ip: meta.ip });
  }

  private async findLiveInvitation(token: string) {
    const inv = await this.prisma.invitation.findUnique({ where: { tokenHash: sha256(token) }, include: { workspace: { select: { name: true } } } });
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= new Date()) throw new BadRequestException('This invitation is invalid or has expired. Ask for a new one.');
    return inv;
  }

  /** Not rate limited on purpose: tokens are 256-bit, so guessing is infeasible, and a shared limit would let anyone lock everyone out. */
  async previewInvitation(token: string) {
    const inv = await this.findLiveInvitation(token);
    return { workspaceName: inv.workspace.name, role: inv.role, email: inv.email };
  }

  async acceptInvitation(userId: string, sessionId: string, token: string, meta: ClientMeta) {
    this.limiter.check(`invite-accept:${userId}`, 20, 3_600_000);
    const [inv, user] = await Promise.all([this.findLiveInvitation(token), this.prisma.user.findUniqueOrThrow({ where: { id: userId } })]);
    if (user.email !== inv.email) throw new ForbiddenException('This invitation was sent to a different email address. Log in with that account.');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count === 0) throw new BadRequestException('This invitation was already used.');
      await tx.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId } }, update: {}, create: { workspaceId: inv.workspaceId, userId, role: inv.role } });
      await tx.session.update({ where: { id: sessionId }, data: { activeWorkspaceId: inv.workspaceId } });
    });
    await this.audit.log({ workspaceId: inv.workspaceId, actorUserId: userId, action: 'invitation.accept', targetType: 'invitation', targetId: inv.id, ip: meta.ip });
    return this.auth.buildMe(userId, inv.workspaceId);
  }
}
