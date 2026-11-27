import { BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LoginInput, MeResponse, SignupInput } from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { loadConfig, primaryWebOrigin } from '../../common/config';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { randomToken, sha256 } from '../../common/tokens';
import { Mailer } from '../mail/mailer';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

export interface ClientMeta { ip?: string | null; userAgent?: string | null }
const HOUR = 3_600_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('AuthService');
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
  ) {}

  async buildMe(userId: string, activeWorkspaceId: string | null): Promise<MeResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: { include: { workspace: true }, orderBy: { createdAt: 'asc' } } },
    });
    const workspaces = user.memberships.map((m) => ({ id: m.workspace.id, name: m.workspace.name, slug: m.workspace.slug, role: m.role, timezone: m.workspace.timezone }));
    const active = workspaces.some((w) => w.id === activeWorkspaceId) ? activeWorkspaceId : (workspaces[0]?.id ?? null);
    return { user: { id: user.id, email: user.email, name: user.name, emailVerified: user.emailVerifiedAt !== null }, workspaces, activeWorkspaceId: active };
  }

  async register(input: SignupInput, meta: ClientMeta) {
    this.limiter.check(`register:${meta.ip}`, 10, HOUR);
    this.limiter.check('register:all', 300, HOUR);
    if (await this.prisma.user.findUnique({ where: { email: input.email } })) throw new ConflictException('An account with this email already exists. Log in instead.');
    const passwordHash = await this.passwords.hash(input.password);
    let user;
    try {
      user = await this.prisma.user.create({ data: { email: input.email, name: input.name, passwordHash } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('An account with this email already exists. Log in instead.');
      throw e;
    }
    await this.sendVerification(user.id, user.email);
    const created = await this.sessions.create(user.id, meta);
    await this.audit.log({ actorUserId: user.id, action: 'auth.register', targetType: 'user', targetId: user.id, ip: meta.ip });
    return { me: await this.buildMe(user.id, null), ...created };
  }

  async login(input: LoginInput, meta: ClientMeta) {
    this.limiter.check(`login-ip:${meta.ip}`, 60, 15 * 60_000);
    this.limiter.check(`login:${meta.ip}:${input.email}`, 10, 15 * 60_000);
    this.limiter.check(`login-email:${input.email}`, 40, 15 * 60_000);
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await this.passwords.verify(user?.passwordHash, input.password);
    if (!user || !ok || user.disabledAt) {
      await this.audit.log({ action: 'auth.login_failed', metadata: { email: input.email }, ip: meta.ip });
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const me = await this.buildMe(user.id, null);
    const created = await this.sessions.create(user.id, meta, me.activeWorkspaceId);
    await this.audit.log({ actorUserId: user.id, workspaceId: me.activeWorkspaceId, action: 'auth.login', ip: meta.ip });
    return { me, ...created };
  }

  async logout(sessionId: string, userId: string, meta: ClientMeta) {
    await this.sessions.revoke(sessionId);
    await this.audit.log({ actorUserId: userId, action: 'auth.logout', ip: meta.ip });
  }

  private async sendVerification(userId: string, email: string) {
    await this.prisma.emailVerificationToken.deleteMany({ where: { userId, usedAt: null } });
    const token = randomToken();
    await this.prisma.emailVerificationToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 24 * HOUR) } });
    const link = `${primaryWebOrigin(loadConfig())}/verify-email?token=${token}`;
    await this.mailer.send({ to: email, subject: 'Verify your NiansMail email', text: `Confirm your email address to finish setting up your account:\n\n${link}\n\nThis link works for 24 hours. If you did not create an account, ignore this message.` });
  }

  async resendVerification(userId: string) {
    this.limiter.check(`resend:${userId}`, 3, HOUR);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return;
    await this.sendVerification(user.id, user.email);
  }

  async verifyEmail(token: string, meta: ClientMeta) {
    this.limiter.check(`verify:${meta.ip}`, 20, HOUR);
    const record = await this.prisma.emailVerificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) throw new BadRequestException('This link is invalid or has expired. Request a new verification email.');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count === 0) throw new BadRequestException('This link is invalid or has expired. Request a new verification email.');
      await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
    });
    await this.audit.log({ actorUserId: record.userId, action: 'auth.email_verified', ip: meta.ip });
  }

  /** Always succeeds from the caller's point of view, so it cannot be used to discover accounts. */
  async forgotPassword(email: string, meta: ClientMeta) {
    this.limiter.check(`forgot-ip:${meta.ip}`, 10, HOUR);
    this.limiter.check(`forgot:${email}`, 3, HOUR);
    this.limiter.check('forgot:all', 300, HOUR);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.disabledAt) return;
    await this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    const token = randomToken();
    await this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + HOUR) } });
    const link = `${primaryWebOrigin(loadConfig())}/reset-password?token=${token}`;
    this.sendQuietly({ to: user.email, subject: 'Reset your NiansMail password', text: `Choose a new password:\n\n${link}\n\nThis link works for 1 hour. If you did not ask for this, ignore this message.` });
    await this.audit.log({ actorUserId: user.id, action: 'auth.password_reset_requested', ip: meta.ip });
  }

  async resetPassword(token: string, password: string, meta: ClientMeta) {
    this.limiter.check(`reset:${meta.ip}`, 20, HOUR);
    const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) throw new BadRequestException('This link is invalid or has expired. Ask for a new reset link.');
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count === 0) throw new BadRequestException('This link is invalid or has expired. Ask for a new reset link.');
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
    });
    await this.sessions.revokeAllForUser(record.userId);
    await this.audit.log({ actorUserId: record.userId, action: 'auth.password_reset', ip: meta.ip });
  }

  /** Sends without making the caller wait, so response time does not reveal whether an account exists. */
  private sendQuietly(message: Parameters<Mailer['send']>[0]) {
    void this.mailer.send(message).catch((err) => this.logger.error({ err }, 'Failed to send email'));
  }

  async updateName(userId: string, name: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { name } });
  }
}
