import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, type Mailbox } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  describeRenderProblems, isOAuthProvider, MAX_MAILBOXES_PER_WORKSPACE, mailboxStatus, OAUTH_PROVIDER_LABEL, renderTemplate, SAMPLE_LEAD, type SendTestInput, type SendTestResult, type TemplateLead, type ConnectMailboxInput, type MailboxCheckResult, type MailboxConnectionInput, type MailboxDto, type MailServerDto,
  type MailSecurity, type OAuthProvider, type ProtocolCheck, type UpdateMailboxInput,
} from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { loadConfig } from '../../common/config';
import { loadTemplateLead } from '../../common/template-lead';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { assertMailPort, MailHostError, resolveMailHost, type Resolver } from './mail-host-guard';
import { MailProvider, type VerifyTarget } from './mail-provider';
import { OAuthClient, OAuthError } from './oauth-client';

export interface Actor { userId: string; ip?: string | null }

/** Settings that decide how strict connections are. A provider object so tests can change them; production reads the environment once. */
export class MailPolicy {
  /** Development and tests only (see MAIL_DEV_RELAXED). */
  relaxed = loadConfig().MAIL_DEV_RELAXED === '1';
  /** Replaced in tests to simulate DNS answers. */
  resolver?: Resolver;
  timeoutMs = 10_000;
}

/**
 * At most this many outbound mail operations run at once in this process. Each one holds sockets and memory for up to
 * 15 seconds and is aimed at a server a user chose, so a burst of them must queue at the door, not pile up inside.
 */
export class OutboundGate {
  private active = 0;
  constructor(private readonly max = 8) {}
  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) throw new HttpException('Too many mail connections are being checked right now. Try again in a moment.', 503);
    this.active++;
    try { return await job(); } finally { this.active--; }
  }
}

const dup = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
const aadFor = (workspaceId: string, mailboxId: string) => `mailbox:${workspaceId}:${mailboxId}`;

export function toDto(m: Mailbox): MailboxDto {
  const server = (host: string, port: number, security: MailSecurity, username: string): MailServerDto => ({ host, port, security, username });
  return {
    id: m.id, email: m.email, fromName: m.fromName, provider: m.provider,
    status: mailboxStatus(m), statusMessage: m.lastCheckOk ? null : m.lastCheckMessage, dailyLimit: m.dailyLimit,
    smtp: server(m.smtpHost, m.smtpPort, m.smtpSecurity, m.smtpUsername),
    imap: server(m.imapHost, m.imapPort, m.imapSecurity, m.imapUsername),
    lastCheckedAt: m.lastCheckedAt?.toISOString() ?? null, pausedAt: m.pausedAt?.toISOString() ?? null, createdAt: m.createdAt.toISOString(),
  };
}

/**
 * Connecting, checking and managing mailboxes. Every query is scoped to the workspace. The password is encrypted before
 * it is stored, decrypted only to open a connection, and appears in no response, log line or audit record.
 */
@Injectable()
export class MailboxesService {
  private readonly policy = new MailPolicy();
  private readonly gate = new OutboundGate();
  private readonly log = new Logger('Mailboxes');

  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly crypto: CryptoService,
    private readonly limiter: RateLimiter, private readonly provider: MailProvider, private readonly oauth: OAuthClient,
  ) {}

  /** Exposed so tests can tighten or loosen the rules. */
  get settings(): MailPolicy { return this.policy; }

  // ---- reading ----

  async list(workspaceId: string): Promise<MailboxDto[]> {
    const rows = await this.prisma.mailbox.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    return rows.map(toDto);
  }

  async get(workspaceId: string, id: string): Promise<MailboxDto> { return toDto(await this.find(workspaceId, id)); }

  private async find(workspaceId: string, id: string): Promise<Mailbox> {
    const m = await this.prisma.mailbox.findFirst({ where: { id, workspaceId, deletedAt: null } });
    if (!m) throw new NotFoundException('Mailbox not found.');
    return m;
  }

  // ---- checking a connection ----

  /**
   * Each check opens real connections to a server a user named, and its answer says whether a login works. So it is limited
   * per person, per workspace and, across everyone, per server-and-username (so the endpoint cannot be used to guess one
   * account's password at a mail provider), and only people who verified their email may use it.
   */
  private async throttle(workspaceId: string, userId: string, targets: { host: string; username: string }[] = []) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before connecting a mailbox. The link was sent when you signed up.');
    this.limiter.check(`mailbox-check:user:${userId}`, 12, 60_000);
    this.limiter.check(`mailbox-check:ws:${workspaceId}`, 60, 3_600_000);
    for (const t of new Map(targets.map((x) => [`${x.host}|${x.username.toLowerCase()}`, x])).keys()) this.limiter.check(`mailbox-target:${t}`, 10, 600_000);
  }

  private record(kind: string, workspaceId: string, actor: Actor, s: { host: string; port: number }, ok: boolean) {
    // Who pointed the server at which host, and how it went, so a complaint from a mail provider can be traced. Never the password.
    this.log.log({ event: `mailbox.${kind}`, workspaceId, userId: actor.userId, host: s.host, port: s.port, ok });
  }

  private async checkOne(kind: 'smtp' | 'imap', s: { host: string; port: number; security: MailSecurity; username?: string }, email: string, password: string, oauth = false): Promise<ProtocolCheck> {
    const relaxed = this.policy.relaxed;
    let ip: string;
    try {
      assertMailPort(kind, s.port, relaxed);
      ip = await resolveMailHost(s.host, { relaxed, resolver: this.policy.resolver });
    } catch (e) {
      if (e instanceof MailHostError) return { ok: false, message: e.message };
      throw e;
    }
    const target: VerifyTarget = { host: s.host, ip, port: s.port, security: s.security, username: s.username ?? email, password, oauth };
    const opts = { strictTls: !relaxed, timeoutMs: this.policy.timeoutMs };
    return kind === 'smtp' ? this.provider.verifySmtp(target, opts) : this.provider.verifyImap(target, opts);
  }

  /** `input.password` is the proof of login: a password, or an access token when `oauth` is true. */
  private async runCheck(input: MailboxConnectionInput & { oauth?: boolean }, ctx: { workspaceId: string; actor: Actor; kind: string }): Promise<MailboxCheckResult> {
    return this.gate.run(async () => {
      const [smtp, imap] = await Promise.all([
        this.checkOne('smtp', input.smtp, input.email, input.password, input.oauth),
        this.checkOne('imap', input.imap, input.email, input.password, input.oauth),
      ]);
      this.record(`${ctx.kind}.smtp`, ctx.workspaceId, ctx.actor, input.smtp, smtp.ok);
      this.record(`${ctx.kind}.imap`, ctx.workspaceId, ctx.actor, input.imap, imap.ok);
      return { smtp, imap, ok: smtp.ok && imap.ok };
    });
  }

  /** Test a connection without saving anything (the "Test connection" button). */
  async test(workspaceId: string, actor: Actor, input: MailboxConnectionInput): Promise<MailboxCheckResult> {
    await this.throttle(workspaceId, actor.userId, [{ host: input.smtp.host, username: input.smtp.username ?? input.email }, { host: input.imap.host, username: input.imap.username ?? input.email }]);
    return this.runCheck(input, { workspaceId, actor, kind: 'test' });
  }

  private failure(result: MailboxCheckResult): BadRequestException {
    return new BadRequestException({ message: 'We could not connect to this mailbox. Nothing was saved.', details: result });
  }

  // ---- connecting ----

  async create(workspaceId: string, actor: Actor, input: ConnectMailboxInput): Promise<MailboxDto> {
    await this.throttle(workspaceId, actor.userId, [{ host: input.smtp.host, username: input.smtp.username ?? input.email }, { host: input.imap.host, username: input.imap.username ?? input.email }]);
    const result = await this.runCheck(input, { workspaceId, actor, kind: 'connect' });
    if (!result.ok) throw this.failure(result);

    const existing = await this.prisma.mailbox.findUnique({ where: { workspaceId_email: { workspaceId, email: input.email } } });
    if (existing && !existing.deletedAt) throw new ConflictException('This mailbox is already connected.');
    if ((await this.prisma.mailbox.count({ where: { workspaceId, deletedAt: null } })) >= MAX_MAILBOXES_PER_WORKSPACE) {
      throw new BadRequestException(`A workspace can have up to ${MAX_MAILBOXES_PER_WORKSPACE} mailboxes. Remove one you no longer use first.`);
    }
    const id = existing?.id ?? randomUUID();
    const sealed = this.crypto.seal(JSON.stringify({ password: input.password }), aadFor(workspaceId, id));
    const settings = {
      // A removed Google or Microsoft mailbox that is added again with a password becomes a password mailbox.
      provider: 'smtp_imap' as const,
      fromName: input.fromName || null, dailyLimit: input.dailyLimit,
      smtpHost: input.smtp.host, smtpPort: input.smtp.port, smtpSecurity: input.smtp.security, smtpUsername: input.smtp.username ?? input.email,
      imapHost: input.imap.host, imapPort: input.imap.port, imapSecurity: input.imap.security, imapUsername: input.imap.username ?? input.email,
      lastCheckOk: true, lastCheckMessage: null, lastCheckedAt: new Date(), pausedAt: null, deletedAt: null,
    };
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const m = existing
          ? await tx.mailbox.update({ where: { id }, data: settings })
          : await tx.mailbox.create({ data: { id, workspaceId, email: input.email, createdBy: actor.userId, ...settings } });
        await tx.mailboxCredential.upsert({ where: { mailboxId: id }, create: { mailboxId: id, ...sealed }, update: sealed });
        return m;
      });
      await this.audit.log({ workspaceId, actorUserId: actor.userId, action: existing ? 'mailbox.reconnected' : 'mailbox.connected', targetType: 'mailbox', targetId: id, ip: actor.ip, metadata: { smtpHost: input.smtp.host, imapHost: input.imap.host } });
      return toDto(row);
    } catch (e) {
      if (dup(e)) throw new ConflictException('This mailbox is already connected.');
      throw e;
    }
  }

  // ---- managing ----

  async update(workspaceId: string, actor: Actor, id: string, input: UpdateMailboxInput): Promise<MailboxDto> {
    await this.find(workspaceId, id);
    const row = await this.prisma.mailbox.update({
      where: { id },
      data: { ...(input.fromName !== undefined ? { fromName: input.fromName || null } : {}), ...(input.dailyLimit !== undefined ? { dailyLimit: input.dailyLimit } : {}) },
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'mailbox.updated', targetType: 'mailbox', targetId: id, ip: actor.ip, metadata: { dailyLimit: input.dailyLimit ?? null } });
    return toDto(row);
  }

  async setPaused(workspaceId: string, actor: Actor, id: string, paused: boolean): Promise<MailboxDto> {
    await this.find(workspaceId, id);
    const row = await this.prisma.mailbox.update({ where: { id }, data: { pausedAt: paused ? new Date() : null } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: paused ? 'mailbox.paused' : 'mailbox.resumed', targetType: 'mailbox', targetId: id, ip: actor.ip });
    return toDto(row);
  }

  /** The password this server will use, opened only for the duration of a check. */
  private async openPassword(m: Mailbox): Promise<string> {
    const cred = await this.prisma.mailboxCredential.findUnique({ where: { mailboxId: m.id } });
    if (!cred) throw new ConflictException('This mailbox has no saved password. Enter the password again.');
    try {
      const parsed = JSON.parse(this.crypto.open(cred, aadFor(m.workspaceId, m.id))) as { password?: unknown };
      if (typeof parsed.password !== 'string') throw new Error('malformed');
      return parsed.password;
    } catch {
      // Most likely ENCRYPTION_KEY changed since the password was saved. Nothing secret is logged, only which mailbox.
      this.log.error({ event: 'mailbox.credential_unreadable', mailboxId: m.id, workspaceId: m.workspaceId }, 'A saved mailbox password could not be decrypted. Was ENCRYPTION_KEY changed?');
      throw new ConflictException('The saved password could not be read. Enter the password again.');
    }
  }

  /** What proves a login for this mailbox right now: its password, or a fresh access token made from its stored refresh token. */
  private async openAuth(m: Mailbox): Promise<{ secret: string; oauth: boolean }> {
    if (!isOAuthProvider(m.provider)) return { secret: await this.openPassword(m), oauth: false };
    const provider = m.provider;
    const label = OAUTH_PROVIDER_LABEL[provider];
    const cached = this.oauth.cached(m.id);
    if (cached) return { secret: cached, oauth: true };
    const refreshToken = await this.openRefreshToken(m);
    try {
      const t = await this.oauth.refresh(provider, refreshToken);
      this.oauth.remember(m.id, t.accessToken, t.expiresInSec);
      // Microsoft hands out a new refresh token each time; the old one stops working after a while, so the new one is kept.
      if (t.refreshToken && t.refreshToken !== refreshToken) await this.saveRefreshToken(m, t.refreshToken);
      return { secret: t.accessToken, oauth: true };
    } catch (e) {
      this.oauth.forget(m.id);
      if (e instanceof OAuthError && e.kind === 'invalid_grant') {
        const message = `${label} no longer lets NiansMail use this account. Connect it again with Continue with ${label}.`;
        await this.prisma.mailbox.update({ where: { id: m.id }, data: { lastCheckOk: false, lastCheckMessage: message, lastCheckedAt: new Date() } });
        throw new ConflictException(message);
      }
      this.log.warn({ event: 'mailbox.oauth_refresh_failed', mailboxId: m.id, workspaceId: m.workspaceId, kind: e instanceof OAuthError ? e.kind : 'unknown' });
      throw new ServiceUnavailableException(`We could not reach ${label} to renew the sign-in. Try again in a moment.`);
    }
  }

  private async openRefreshToken(m: Mailbox): Promise<string> {
    const cred = await this.prisma.mailboxCredential.findUnique({ where: { mailboxId: m.id } });
    if (!cred) throw new ConflictException('This mailbox has no saved sign-in. Connect it again.');
    try {
      const parsed = JSON.parse(this.crypto.open(cred, aadFor(m.workspaceId, m.id))) as { refreshToken?: unknown };
      if (typeof parsed.refreshToken !== 'string') throw new Error('malformed');
      return parsed.refreshToken;
    } catch {
      this.log.error({ event: 'mailbox.credential_unreadable', mailboxId: m.id, workspaceId: m.workspaceId }, 'A saved mailbox sign-in could not be decrypted. Was ENCRYPTION_KEY changed?');
      throw new ConflictException('The saved sign-in could not be read. Connect the mailbox again.');
    }
  }

  private async saveRefreshToken(m: Mailbox, refreshToken: string): Promise<void> {
    const sealed = this.crypto.seal(JSON.stringify({ refreshToken }), aadFor(m.workspaceId, m.id));
    await this.prisma.mailboxCredential.update({ where: { mailboxId: m.id }, data: sealed });
  }

  /**
   * Saves a mailbox that signed in with Google or Microsoft. The sign-in is proved the same way a password is: both mail
   * servers must accept the access token before anything is saved. Connecting an address that is already connected the same
   * way renews its sign-in; one connected with a password (or the other provider) must be removed first.
   */
  async connectOAuth(workspaceId: string, actor: Actor, input: { provider: OAuthProvider; email: string; fromName?: string | null; refreshToken: string; accessToken: string; expiresInSec: number }): Promise<{ mailbox: MailboxDto; renewed: boolean }> {
    const { smtp, imap } = this.oauth.mailTargets(input.provider);
    await this.throttle(workspaceId, actor.userId, [{ host: smtp.host, username: input.email }, { host: imap.host, username: input.email }]);
    const result = await this.runCheck({
      email: input.email, password: input.accessToken, oauth: true,
      smtp: { ...smtp, username: input.email }, imap: { ...imap, username: input.email },
    }, { workspaceId, actor, kind: 'oauth' });
    if (!result.ok) throw this.failure(result);

    const existing = await this.prisma.mailbox.findUnique({ where: { workspaceId_email: { workspaceId, email: input.email } } });
    const active = existing && !existing.deletedAt;
    if (active && existing.provider !== input.provider) {
      throw new ConflictException('This mailbox is already connected with a different sign-in. Remove it first, then connect it again.');
    }
    if (!active && (await this.prisma.mailbox.count({ where: { workspaceId, deletedAt: null } })) >= MAX_MAILBOXES_PER_WORKSPACE) {
      throw new BadRequestException(`A workspace can have up to ${MAX_MAILBOXES_PER_WORKSPACE} mailboxes. Remove one you no longer use first.`);
    }
    const id = existing?.id ?? randomUUID();
    const sealed = this.crypto.seal(JSON.stringify({ refreshToken: input.refreshToken }), aadFor(workspaceId, id));
    const server = (s: { host: string; port: number; security: MailSecurity }) => ({ host: s.host, port: s.port, security: s.security });
    const connection = {
      provider: input.provider,
      smtpHost: server(smtp).host, smtpPort: smtp.port, smtpSecurity: smtp.security, smtpUsername: input.email,
      imapHost: server(imap).host, imapPort: imap.port, imapSecurity: imap.security, imapUsername: input.email,
      lastCheckOk: true, lastCheckMessage: null, lastCheckedAt: new Date(), deletedAt: null,
    };
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const m = existing
          // Renewing keeps the person's chosen name, daily limit and pause. Restoring a removed one starts fresh.
          ? await tx.mailbox.update({ where: { id }, data: active ? connection : { ...connection, fromName: input.fromName ?? null, dailyLimit: 30, pausedAt: null } })
          : await tx.mailbox.create({ data: { id, workspaceId, email: input.email, createdBy: actor.userId, fromName: input.fromName ?? null, ...connection } });
        await tx.mailboxCredential.upsert({ where: { mailboxId: id }, create: { mailboxId: id, ...sealed }, update: sealed });
        return m;
      });
      this.oauth.remember(id, input.accessToken, input.expiresInSec);
      await this.audit.log({ workspaceId, actorUserId: actor.userId, action: existing ? 'mailbox.reconnected' : 'mailbox.connected', targetType: 'mailbox', targetId: id, ip: actor.ip, metadata: { provider: input.provider } });
      return { mailbox: toDto(row), renewed: Boolean(active) };
    } catch (e) {
      if (dup(e)) throw new ConflictException('This mailbox is already connected.');
      throw e;
    }
  }

  private connectionOf(m: Mailbox, password: string, oauth = false): MailboxConnectionInput & { oauth: boolean } {
    return {
      email: m.email, password, oauth,
      smtp: { host: m.smtpHost, port: m.smtpPort, security: m.smtpSecurity, username: m.smtpUsername },
      imap: { host: m.imapHost, port: m.imapPort, security: m.imapSecurity, username: m.imapUsername },
    };
  }

  /** Re-check a saved mailbox with its stored password and record the outcome. */
  async recheck(workspaceId: string, actor: Actor, id: string): Promise<{ mailbox: MailboxDto; result: MailboxCheckResult }> {
    const m = await this.find(workspaceId, id);
    await this.throttle(workspaceId, actor.userId, [{ host: m.smtpHost, username: m.smtpUsername }, { host: m.imapHost, username: m.imapUsername }]);
    const auth = await this.openAuth(m);
    const result = await this.runCheck(this.connectionOf(m, auth.secret, auth.oauth), { workspaceId, actor, kind: 'recheck' });
    const message = result.ok ? null : [result.smtp.ok ? null : `Sending: ${result.smtp.message}`, result.imap.ok ? null : `Replies: ${result.imap.message}`].filter(Boolean).join(' ');
    const row = await this.prisma.mailbox.update({ where: { id }, data: { lastCheckOk: result.ok, lastCheckMessage: message, lastCheckedAt: new Date() } });
    return { mailbox: toDto(row), result };
  }

  /** Replace the password (for example after changing it with the provider). Only saved if the new one works. */
  async setPassword(workspaceId: string, actor: Actor, id: string, password: string): Promise<MailboxDto> {
    const m = await this.find(workspaceId, id);
    if (isOAuthProvider(m.provider)) {
      throw new BadRequestException(`This mailbox signs in with ${OAUTH_PROVIDER_LABEL[m.provider]}, so it has no password to change. To renew the sign-in, connect it again with Continue with ${OAUTH_PROVIDER_LABEL[m.provider]}.`);
    }
    await this.throttle(workspaceId, actor.userId, [{ host: m.smtpHost, username: m.smtpUsername }, { host: m.imapHost, username: m.imapUsername }]);
    const result = await this.runCheck(this.connectionOf(m, password), { workspaceId, actor, kind: 'password' });
    if (!result.ok) throw this.failure(result);
    const sealed = this.crypto.seal(JSON.stringify({ password }), aadFor(workspaceId, id));
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.mailboxCredential.upsert({ where: { mailboxId: id }, create: { mailboxId: id, ...sealed }, update: sealed });
      return tx.mailbox.update({ where: { id }, data: { lastCheckOk: true, lastCheckMessage: null, lastCheckedAt: new Date() } });
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'mailbox.password_changed', targetType: 'mailbox', targetId: id, ip: actor.ip });
    return toDto(row);
  }

  // ---- sending a test email ----

  /**
   * Who a test email may go to. The mailbox's own address and people in this workspace need nothing more. Any other address needs the
   * person to confirm it is theirs or that its owner agreed to get a test, and is limited more tightly (see sendTest). Anything
   * sent is labelled as a test and carries a footer saying so.
   */
  private async testRecipientKind(workspaceId: string, mailbox: Mailbox, to: string, confirmed: boolean | undefined): Promise<'own' | 'outside'> {
    if (to === mailbox.email) return 'own';
    const member = await this.prisma.workspaceMember.findFirst({ where: { workspaceId, user: { email: to } }, select: { id: true } });
    if (member) return 'own';
    if (confirmed === true) return 'outside';
    throw new BadRequestException('To send a test to another address, tick the box to confirm the address is yours or that the person agreed to receive it.');
  }

  private leadForTest(workspaceId: string, leadId?: string): Promise<TemplateLead> { return loadTemplateLead(this.prisma, workspaceId, leadId); }

  async sendTest(workspaceId: string, actor: Actor, id: string, input: SendTestInput): Promise<SendTestResult> {
    const m = await this.find(workspaceId, id);
    if (m.pausedAt) throw new ConflictException('This mailbox is paused. Resume it before sending.');
    const kind = await this.testRecipientKind(workspaceId, m, input.to, input.confirmed);
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before sending from a mailbox. The link was sent when you signed up.');
    this.limiter.check(`mailbox-test-send:user:${actor.userId}`, 30, 3_600_000);
    this.limiter.check(`mailbox-test-send:mailbox:${id}`, 60, 3_600_000);
    // A message to someone outside the workspace is limited harder: 3 an hour to one address and 20 an hour for the workspace.
    if (kind === 'outside') {
      this.limiter.check(`mailbox-test-outside:ws:${workspaceId}`, 20, 3_600_000);
      this.limiter.check(`mailbox-test-outside:to:${input.to}`, 3, 3_600_000);
    }

    const lead = await this.leadForTest(workspaceId, input.leadId);
    const subject = renderTemplate(input.subject, lead);
    const body = renderTemplate(input.body, lead);
    const problem = describeRenderProblems({ missing: [...new Set([...subject.missing, ...body.missing])], unknown: [...new Set([...subject.unknown, ...body.unknown])] });
    if (problem) throw new BadRequestException(`This email cannot be sent yet: ${problem}`);

    const auth = await this.openAuth(m);
    const label = `[Test] ${subject.text}`.slice(0, 300);
    const base = { to: input.to, subject: label };
    const smtp = { host: m.smtpHost, port: m.smtpPort, security: m.smtpSecurity, username: m.smtpUsername };
    const relaxed = this.policy.relaxed;
    let ip: string;
    try {
      assertMailPort('smtp', smtp.port, relaxed);
      ip = await resolveMailHost(smtp.host, { relaxed, resolver: this.policy.resolver });
    } catch (e) {
      if (e instanceof MailHostError) return { ok: false, ...base, message: e.message };
      throw e;
    }
    const result = await this.gate.run(() => this.provider.send(
      { ...smtp, ip, password: auth.secret, oauth: auth.oauth },
      {
        from: { name: m.fromName, address: m.email }, to: input.to, subject: label,
        text: `${body.text}\n\n--\nThis is a test message from NiansMail. Waits, conditions and tracking were skipped.`,
        headers: { 'X-NiansMail-Test': '1' },
      },
      { strictTls: !relaxed, timeoutMs: this.policy.timeoutMs },
    ));
    this.record('send', workspaceId, actor, smtp, result.ok);
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: result.ok ? 'mailbox.test_sent' : 'mailbox.test_failed', targetType: 'mailbox', targetId: id, ip: actor.ip, metadata: { toOutside: kind === 'outside' } });
    return { ...base, ...result };
  }

  /** The row is kept (campaign history will point at it); the password is erased immediately. */
  async remove(workspaceId: string, actor: Actor, id: string): Promise<void> {
    await this.find(workspaceId, id);
    await this.prisma.$transaction([
      this.prisma.mailboxCredential.deleteMany({ where: { mailboxId: id } }),
      this.prisma.mailbox.update({ where: { id }, data: { deletedAt: new Date(), pausedAt: new Date(), lastCheckOk: false } }),
    ]);
    this.oauth.forget(id);
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'mailbox.removed', targetType: 'mailbox', targetId: id, ip: actor.ip });
  }
}
