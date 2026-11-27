import { Injectable, Logger } from '@nestjs/common';

export interface MailMessage { to: string; subject: string; text: string }

export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;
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
