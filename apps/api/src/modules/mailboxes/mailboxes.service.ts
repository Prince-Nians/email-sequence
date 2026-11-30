import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type Mailbox } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  describeRenderProblems, MAX_MAILBOXES_PER_WORKSPACE, mailboxStatus, renderTemplate, SAMPLE_LEAD, type SendTestInput, type SendTestResult, type TemplateLead, type ConnectMailboxInput, type MailboxCheckResult, type MailboxConnectionInput, type MailboxDto, type MailServerDto,
  type MailSecurity, type ProtocolCheck, type UpdateMailboxInput,
} from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { loadConfig } from '../../common/config';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { assertMailPort, MailHostError, resolveMailHost, type Resolver } from './mail-host-guard';
import { MailProvider, type VerifyTarget } from './mail-provider';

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
    private readonly limiter: RateLimiter, private readonly provider: MailProvider,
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

  private async checkOne(kind: 'smtp' | 'imap', s: { host: string; port: number; security: MailSecurity; username?: string }, email: string, password: string): Promise<ProtocolCheck> {
    const relaxed = this.policy.relaxed;
    let ip: string;
    try {
      assertMailPort(kind, s.port, relaxed);
      ip = await resolveMailHost(s.host, { relaxed, resolver: this.policy.resolver });
    } catch (e) {
      if (e instanceof MailHostError) return { ok: false, message: e.message };
      throw e;
    }
    const target: VerifyTarget = { host: s.host, ip, port: s.port, security: s.security, username: s.username ?? email, password };
    const opts = { strictTls: !relaxed, timeoutMs: this.policy.timeoutMs };
    return kind === 'smtp' ? this.provider.verifySmtp(target, opts) : this.provider.verifyImap(target, opts);
  }

  private async runCheck(input: MailboxConnectionInput, ctx: { workspaceId: string; actor: Actor; kind: string }): Promise<MailboxCheckResult> {
    return this.gate.run(async () => {
      const [smtp, imap] = await Promise.all([
        this.checkOne('smtp', input.smtp, input.email, input.password),
        this.checkOne('imap', input.imap, input.email, input.password),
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

  private connectionOf(m: Mailbox, password: string): MailboxConnectionInput {
    return {
      email: m.email, password,
      smtp: { host: m.smtpHost, port: m.smtpPort, security: m.smtpSecurity, username: m.smtpUsername },
      imap: { host: m.imapHost, port: m.imapPort, security: m.imapSecurity, username: m.imapUsername },
    };
  }

  /** Re-check a saved mailbox with its stored password and record the outcome. */
  async recheck(workspaceId: string, actor: Actor, id: string): Promise<{ mailbox: MailboxDto; result: MailboxCheckResult }> {
    const m = await this.find(workspaceId, id);
    await this.throttle(workspaceId, actor.userId, [{ host: m.smtpHost, username: m.smtpUsername }, { host: m.imapHost, username: m.imapUsername }]);
    const result = await this.runCheck(this.connectionOf(m, await this.openPassword(m)), { workspaceId, actor, kind: 'recheck' });
    const message = result.ok ? null : [result.smtp.ok ? null : `Sending: ${result.smtp.message}`, result.imap.ok ? null : `Replies: ${result.imap.message}`].filter(Boolean).join(' ');
    const row = await this.prisma.mailbox.update({ where: { id }, data: { lastCheckOk: result.ok, lastCheckMessage: message, lastCheckedAt: new Date() } });
    return { mailbox: toDto(row), result };
  }

  /** Replace the password (for example after changing it with the provider). Only saved if the new one works. */
  async setPassword(workspaceId: string, actor: Actor, id: string, password: string): Promise<MailboxDto> {
    const m = await this.find(workspaceId, id);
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
   * Test emails go only to the mailbox's own address or to a person in this workspace, so this cannot be used to send mail
   * to strangers from someone's account. They are labelled as tests and skip waits, conditions and tracking.
   */
  private async assertTestRecipient(workspaceId: string, mailbox: Mailbox, to: string): Promise<void> {
    if (to === mailbox.email) return;
    const member = await this.prisma.workspaceMember.findFirst({ where: { workspaceId, user: { email: to } }, select: { id: true } });
    if (!member) throw new BadRequestException('Test emails can only be sent to this mailbox itself or to someone in this workspace. Use your own address.');
  }

  private async leadForTest(workspaceId: string, leadId?: string): Promise<TemplateLead> {
    if (!leadId) return SAMPLE_LEAD;
    const l = await this.prisma.lead.findFirst({ where: { id: leadId, workspaceId, deletedAt: null } });
    if (!l) throw new NotFoundException('Lead not found.');
    const custom = (typeof l.customFields === 'object' && l.customFields !== null && !Array.isArray(l.customFields) ? l.customFields : {}) as Record<string, string | number | boolean | null>;
    return { email: l.email, firstName: l.firstName, lastName: l.lastName, company: l.company, jobTitle: l.jobTitle, website: l.website, industry: l.industry, country: l.country, location: l.location, custom };
  }

  async sendTest(workspaceId: string, actor: Actor, id: string, input: SendTestInput): Promise<SendTestResult> {
    const m = await this.find(workspaceId, id);
    if (m.pausedAt) throw new ConflictException('This mailbox is paused. Resume it before sending.');
    await this.assertTestRecipient(workspaceId, m, input.to);
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before sending from a mailbox. The link was sent when you signed up.');
    this.limiter.check(`mailbox-test-send:user:${actor.userId}`, 30, 3_600_000);
    this.limiter.check(`mailbox-test-send:mailbox:${id}`, 60, 3_600_000);

    const lead = await this.leadForTest(workspaceId, input.leadId);
    const subject = renderTemplate(input.subject, lead);
    const body = renderTemplate(input.body, lead);
    const problem = describeRenderProblems({ missing: [...new Set([...subject.missing, ...body.missing])], unknown: [...new Set([...subject.unknown, ...body.unknown])] });
    if (problem) throw new BadRequestException(`This email cannot be sent yet: ${problem}`);

    const password = await this.openPassword(m);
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
      { ...smtp, ip, password },
      {
        from: { name: m.fromName, address: m.email }, to: input.to, subject: label,
        text: `${body.text}\n\n--\nThis is a test message from NiansMail. It was sent only to you, and waits, conditions and tracking were skipped.`,
        headers: { 'X-NiansMail-Test': '1' },
      },
      { strictTls: !relaxed, timeoutMs: this.policy.timeoutMs },
    ));
    this.record('send', workspaceId, actor, smtp, result.ok);
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: result.ok ? 'mailbox.test_sent' : 'mailbox.test_failed', targetType: 'mailbox', targetId: id, ip: actor.ip });
    return { ...base, ...result };
  }

  /** The row is kept (campaign history will point at it); the password is erased immediately. */
  async remove(workspaceId: string, actor: Actor, id: string): Promise<void> {
    await this.find(workspaceId, id);
    await this.prisma.$transaction([
      this.prisma.mailboxCredential.deleteMany({ where: { mailboxId: id } }),
      this.prisma.mailbox.update({ where: { id }, data: { deletedAt: new Date(), pausedAt: new Date(), lastCheckOk: false } }),
    ]);
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'mailbox.removed', targetType: 'mailbox', targetId: id, ip: actor.ip });
  }
}
