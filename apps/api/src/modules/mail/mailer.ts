import { Injectable, Logger } from '@nestjs/common';

export interface MailMessage { to: string; subject: string; text: string }

export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;
}

/**
 * What to log when sending fails: enough to diagnose (wrong host, bad login, unverified sender) but never a recipient
 * address, which provider error messages often repeat.
 */
export function mailErrorSummary(err: unknown): { code?: string; command?: string; responseCode?: number; reason: string } {
  const e = (err ?? {}) as { code?: unknown; command?: unknown; responseCode?: unknown; message?: unknown };
  const reason = String(e.message ?? 'unknown error').replace(/[^\s<>"',;]+@[^\s<>"',;]+/g, '[address]').slice(0, 200);
  return {
    code: typeof e.code === 'string' ? e.code : undefined,
    command: typeof e.command === 'string' ? e.command : undefined,
    responseCode: typeof e.responseCode === 'number' ? e.responseCode : undefined,
    reason,
  };
}

/**
 * Development transport: nothing is sent. Messages are logged and kept in memory so the app can be
 * exercised end to end. Refused in production by loadConfig until a real transport exists.
 */
@Injectable()
export class DevMailer extends Mailer {
  private readonly logger = new Logger('DevMailer');
  readonly outbox: (MailMessage & { at: string })[] = [];

  async send(message: MailMessage): Promise<void> {
    this.outbox.unshift({ ...message, at: new Date().toISOString() });
    this.outbox.length = Math.min(this.outbox.length, 50);
    this.logger.warn(`[DEV MAIL, not sent] to=${message.to} subject="${message.subject}"`);
  }
}
