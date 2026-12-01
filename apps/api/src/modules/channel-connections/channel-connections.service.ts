import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, type ChannelConnection } from '@prisma/client';
import {
  describeRenderProblems, hintOf, parseTemplateVariables, PROVIDER_FOR, PROVIDER_LABEL, renderTemplate,
  type ChannelConnectionDto, type ConnectionChannel, type MyOperatorConnectInput, type TwilioConnectInput, type WhatsAppTemplateDto, type WhatsAppTestInput, type WhatsAppTestResult,
} from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { loadTemplateLead } from '../../common/template-lead';
import type { Actor } from '../mailboxes/mailboxes.service';
import { MyOperatorClient, type MyOperatorCreds } from './myoperator-client';
import { ChannelSettings, TwilioClient, type CheckResult } from './twilio-client';

const aadFor = (workspaceId: string, connectionId: string) => `channel:${workspaceId}:${connectionId}`;
const SAVED_UNCHECKED = 'Saved, but not confirmed with MyOperator.';

interface TwilioConfig { accountSid: string; phoneNumber: string }
interface MyOperatorConfig { companyId: string; phoneNumberId: string; wabaId: string }

export function toDto(c: ChannelConnection): ChannelConnectionDto {
  const cfg = (c.config ?? {}) as Partial<TwilioConfig & MyOperatorConfig>;
  const status = c.lastCheckOk === null ? 'saved' : c.lastCheckOk ? 'connected' : 'error';
  return {
    channel: c.channel, provider: c.provider, status,
    statusMessage: status === 'saved' ? (c.lastCheckMessage ?? SAVED_UNCHECKED) : c.lastCheckMessage,
    phoneNumber: cfg.phoneNumber ?? null,
    accountHint: c.provider === 'twilio' ? (cfg.accountSid ? hintOf(cfg.accountSid, 'AC') : null) : (cfg.companyId ? hintOf(cfg.companyId) : null),
    lastCheckedAt: c.lastCheckedAt?.toISOString() ?? null, createdAt: c.createdAt.toISOString(),
  };
}

/**
 * The WhatsApp and SMS accounts a workspace connects. Secrets (a Twilio Auth Token, a MyOperator API key) are encrypted
 * before they are stored, opened only to make a check, and appear in no response, log line or audit record. Twilio details are
 * checked with Twilio before anything is saved. MyOperator details are checked with a read-only look at the account's phone
 * numbers; a login it refuses is not saved, and an answer this app did not expect is saved and labelled as not confirmed.
 */
@Injectable()
export class ChannelConnectionsService {
  private readonly log = new Logger('ChannelConnections');

  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly crypto: CryptoService,
    private readonly limiter: RateLimiter, private readonly twilio: TwilioClient, private readonly myoperator: MyOperatorClient,
    readonly settings: ChannelSettings,
  ) {}

  async list(workspaceId: string): Promise<ChannelConnectionDto[]> {
    const rows = await this.prisma.channelConnection.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toDto);
  }

  private async find(workspaceId: string, channel: ConnectionChannel): Promise<ChannelConnection> {
    const c = await this.prisma.channelConnection.findUnique({ where: { workspaceId_channel: { workspaceId, channel } } });
    if (!c) throw new NotFoundException('This channel is not connected.');
    return c;
  }

  /** Each Twilio check makes the server call Twilio with a stranger's credentials, so it needs a verified email and is limited per person, per workspace and per account. */
  private async throttle(workspaceId: string, userId: string, target?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before connecting a channel. The link was sent when you signed up.');
    this.limiter.check(`channel-check:user:${userId}`, 12, 60_000);
    this.limiter.check(`channel-check:ws:${workspaceId}`, 60, 3_600_000);
    // Across everyone: the same account cannot be hammered with guesses of its token.
    if (target) this.limiter.check(`channel-target:${target.toLowerCase()}`, 10, 600_000);
  }

  private failure(message: string) {
    return new BadRequestException({ message: 'We could not connect this account. Nothing was saved.', details: { ok: false, message } });
  }

  private async save(workspaceId: string, actor: Actor, channel: ConnectionChannel, config: object, secret: Record<string, string>, result: { ok: boolean | null; message: string | null }) {
    const provider = PROVIDER_FOR[channel];
    const existing = await this.prisma.channelConnection.findUnique({ where: { workspaceId_channel: { workspaceId, channel } } });
    const checkFields = { lastCheckOk: result.ok, lastCheckMessage: result.message, lastCheckedAt: result.ok === null ? null : new Date() };
    let row: ChannelConnection;
    try {
      row = await this.prisma.$transaction(async (tx) => {
        const c = existing
          ? await tx.channelConnection.update({ where: { id: existing.id }, data: { provider, config, ...checkFields } })
          : await tx.channelConnection.create({ data: { workspaceId, channel, provider, config, createdBy: actor.userId, ...checkFields } });
        const sealed = this.crypto.seal(JSON.stringify(secret), aadFor(workspaceId, c.id));
        await tx.channelCredential.upsert({ where: { connectionId: c.id }, create: { connectionId: c.id, ...sealed }, update: sealed });
        return c;
      });
    } catch (e) {
      // Two people connecting the same channel at the same moment: the second one loses, and is told so instead of getting an error page.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('This channel was just connected by someone else. Reload the page to see it.');
      throw e;
    }
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: existing ? 'channel.reconnected' : 'channel.connected', targetType: 'channel', targetId: row.id, ip: actor.ip, metadata: { channel, provider } });
    return toDto(row);
  }

  async connectSms(workspaceId: string, actor: Actor, input: TwilioConnectInput): Promise<ChannelConnectionDto> {
    await this.throttle(workspaceId, actor.userId, input.accountSid);
    const result = await this.twilio.check(input);
    this.log.log({ event: 'channel.connect_check', workspaceId, userId: actor.userId, provider: 'twilio', ok: result.ok });
    if (!result.ok) throw this.failure(result.message ?? 'Twilio did not accept these details.');
    return this.save(workspaceId, actor, 'sms', { accountSid: input.accountSid, phoneNumber: input.phoneNumber } satisfies TwilioConfig, { authToken: input.authToken }, { ok: true, message: result.message });
  }

  async connectWhatsApp(workspaceId: string, actor: Actor, input: MyOperatorConnectInput): Promise<ChannelConnectionDto> {
    await this.throttle(workspaceId, actor.userId, `myoperator:${input.companyId}`);
    const result = await this.myoperator.check(input);
    this.log.log({ event: 'channel.connect_check', workspaceId, userId: actor.userId, provider: 'myoperator', outcome: result.outcome });
    if (result.outcome === 'refused' || result.outcome === 'unreachable') throw this.failure(result.message);
    return this.save(
      workspaceId, actor, 'whatsapp',
      { companyId: input.companyId, phoneNumberId: input.phoneNumberId, wabaId: input.wabaId } satisfies MyOperatorConfig, { apiKey: input.apiKey },
      result.outcome === 'confirmed' ? { ok: true, message: null } : { ok: null, message: result.message },
    );
  }

  private async openSecret(c: ChannelConnection): Promise<Record<string, unknown>> {
    const cred = await this.prisma.channelCredential.findUnique({ where: { connectionId: c.id } });
    if (!cred) throw new ConflictException('The saved details for this channel are missing. Connect it again.');
    try {
      return JSON.parse(this.crypto.open(cred, aadFor(c.workspaceId, c.id))) as Record<string, unknown>;
    } catch {
      this.log.error({ event: 'channel.credential_unreadable', connectionId: c.id, workspaceId: c.workspaceId }, 'A saved channel secret could not be decrypted. Was ENCRYPTION_KEY changed?');
      throw new ConflictException('The saved details could not be read. Connect the channel again.');
    }
  }

  /** Re-checks a saved Twilio connection and records the answer. */
  async recheck(workspaceId: string, actor: Actor, channel: ConnectionChannel): Promise<{ connection: ChannelConnectionDto; result: CheckResult }> {
    const c = await this.find(workspaceId, channel);
    let result: CheckResult;
    let ok: boolean | null;
    if (c.provider === 'twilio') {
      const cfg = c.config as unknown as TwilioConfig;
      await this.throttle(workspaceId, actor.userId, cfg.accountSid);
      const secret = await this.openSecret(c);
      if (typeof secret.authToken !== 'string') throw new ConflictException('The saved details could not be read. Connect the channel again.');
      result = await this.twilio.check({ accountSid: cfg.accountSid, authToken: secret.authToken, phoneNumber: cfg.phoneNumber });
      ok = result.ok;
    } else {
      const creds = await this.myoperatorCreds(c);
      await this.throttle(workspaceId, actor.userId, `myoperator:${creds.companyId}`);
      const r = await this.myoperator.check(creds);
      result = { ok: r.outcome === 'confirmed', message: r.message };
      ok = r.outcome === 'confirmed' ? true : r.outcome === 'unconfirmed' ? null : false;
    }
    this.log.log({ event: 'channel.recheck', workspaceId, userId: actor.userId, provider: c.provider, ok });
    const row = await this.prisma.channelConnection.update({ where: { id: c.id }, data: { lastCheckOk: ok, lastCheckMessage: result.message, lastCheckedAt: new Date() } });
    return { connection: toDto(row), result };
  }

  private async myoperatorCreds(c: ChannelConnection): Promise<MyOperatorCreds> {
    const cfg = c.config as unknown as MyOperatorConfig;
    const secret = await this.openSecret(c);
    if (typeof secret.apiKey !== 'string') throw new ConflictException('The saved details could not be read. Connect the channel again.');
    return { apiKey: secret.apiKey, companyId: cfg.companyId, phoneNumberId: cfg.phoneNumberId, wabaId: cfg.wabaId };
  }

  private async whatsappConnection(workspaceId: string): Promise<ChannelConnection> {
    const c = await this.prisma.channelConnection.findUnique({ where: { workspaceId_channel: { workspaceId, channel: 'whatsapp' } } });
    if (!c) throw new NotFoundException('WhatsApp is not connected yet. Connect it under Channels first.');
    if (c.lastCheckOk === false) throw new ConflictException('The WhatsApp connection needs attention. Open Channels, then WhatsApp, and check or replace the details.');
    return c;
  }

  /** The approved templates on the connected MyOperator account, for choosing in a campaign step. */
  async whatsappTemplates(workspaceId: string, actor: Actor): Promise<WhatsAppTemplateDto[]> {
    const c = await this.whatsappConnection(workspaceId);
    this.limiter.check(`whatsapp-templates:user:${actor.userId}`, 30, 60_000);
    const r = await this.myoperator.templates(await this.myoperatorCreds(c));
    if (!r.ok) throw new ServiceUnavailableException(r.message);
    return r.templates;
  }

  /**
   * Sends one real WhatsApp message to one number, as a test. It costs the workspace a message and reaches a person's phone, so it
   * is for admins and owners, needs the person to confirm the number's owner agreed, and is limited per person, per workspace
   * and per number. Variables and text may use {{first_name|there}}, filled in from a sample lead or a chosen real one.
   * The audit record names the channel and provider, never the number.
   */
  async whatsappTest(workspaceId: string, actor: Actor, input: WhatsAppTestInput): Promise<WhatsAppTestResult> {
    const c = await this.whatsappConnection(workspaceId);
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before sending a test. The link was sent when you signed up.');
    this.limiter.check(`whatsapp-test:user:${actor.userId}`, 30, 3_600_000);
    this.limiter.check(`whatsapp-test:ws:${workspaceId}`, 10, 3_600_000);
    this.limiter.check(`whatsapp-test:number:${input.countryCode}${input.number}`, 3, 3_600_000);

    const lead = await loadTemplateLead(this.prisma, workspaceId, input.leadId);
    let data: object;
    if (input.mode === 'template') {
      const { vars } = parseTemplateVariables(input.variables);
      const rendered = Object.entries(vars).map(([k, v]) => [k, renderTemplate(v, lead)] as const);
      const problem = describeRenderProblems({ missing: [...new Set(rendered.flatMap(([, r]) => r.missing))], unknown: [...new Set(rendered.flatMap(([, r]) => r.unknown))] });
      if (problem) throw new BadRequestException(`This message cannot be sent yet: ${problem}`);
      const body = Object.fromEntries(rendered.map(([k, r]) => [k, r.text]));
      data = { type: 'template', language: input.language, context: { template_name: input.templateName, language: input.language, ...(rendered.length ? { body } : {}) } };
    } else {
      const text = renderTemplate(input.message ?? '', lead);
      const problem = describeRenderProblems({ missing: text.missing, unknown: text.unknown });
      if (problem) throw new BadRequestException(`This message cannot be sent yet: ${problem}`);
      data = { type: 'text', context: { body: text.text, preview_url: false } };
    }

    const r = await this.myoperator.send(await this.myoperatorCreds(c), { countryCode: input.countryCode, number: input.number }, data);
    this.log.log({ event: 'channel.test_send', workspaceId, userId: actor.userId, provider: 'myoperator', ok: r.ok, code: r.code });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: r.ok ? 'channel.test_sent' : 'channel.test_failed', targetType: 'channel', targetId: c.id, ip: actor.ip, metadata: { channel: 'whatsapp', provider: 'myoperator', mode: input.mode } });
    // Plain text is accepted by WhatsApp only inside the 24 hours after the person wrote to the business.
    const hint = !r.ok && input.mode === 'text' ? ' Plain text only works if this person wrote to your WhatsApp number in the last 24 hours; otherwise use an approved template.' : '';
    return { ok: r.ok, ...(r.messageId ? { messageId: r.messageId } : {}), ...(r.message ? { message: r.message + hint } : {}), ...(r.code ? { code: r.code } : {}) };
  }

  /** The row and its encrypted secret are deleted at once. The provider account itself is untouched. */
  async remove(workspaceId: string, actor: Actor, channel: ConnectionChannel): Promise<void> {
    const c = await this.find(workspaceId, channel);
    await this.prisma.channelConnection.delete({ where: { id: c.id } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'channel.removed', targetType: 'channel', targetId: c.id, ip: actor.ip, metadata: { channel, provider: c.provider } });
  }
}
