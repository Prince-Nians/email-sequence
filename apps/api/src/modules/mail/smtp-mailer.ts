import { Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import type { AppConfig } from '../../common/config';
import { Mailer, type MailMessage } from './mailer';

/** Sends through any SMTP provider. Plain text only for now; links in the body are the whole interface. */
export class SmtpMailer extends Mailer {
  private readonly logger = new Logger('SmtpMailer');
  private readonly transport: Transporter;
  private readonly from: string;

  /** `transport` can be injected (tests use nodemailer's in-memory JSON transport). */
  constructor(config: Pick<AppConfig, 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASS' | 'MAIL_FROM'>, transport?: Transporter) {
    super();
    this.from = config.MAIL_FROM!;
    this.transport = transport ?? nodemailer.createTransport({
      host: config.SMTP_HOST, port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465, // 465 is implicit TLS; 587/25 upgrade with STARTTLS
      requireTLS: config.SMTP_PORT !== 465,
      auth: config.SMTP_USER && config.SMTP_PASS ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    });
  }

  async send(message: MailMessage): Promise<void> {
    // A subject comes from user-controlled names; never let it carry a line break into the headers.
    const subject = message.subject.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim();
    const info = await this.transport.sendMail({ from: this.from, to: message.to, subject, text: message.text });
    this.logger.log(`Sent "${subject}" (message id ${info.messageId})`); // never log the address or body
  }
}
