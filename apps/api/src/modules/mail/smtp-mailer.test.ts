import nodemailer from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { SmtpMailer } from './smtp-mailer';

const config = { SMTP_HOST: 'smtp.example.com', SMTP_PORT: 587, SMTP_USER: 'u', SMTP_PASS: 'p', MAIL_FROM: 'NiansMail <hello@example.com>' };

describe('SmtpMailer', () => {
  it('sends from the configured address with the given subject and body', async () => {
    const mailer = new SmtpMailer(config, nodemailer.createTransport({ jsonTransport: true }));
    const spy: { sent?: Record<string, unknown> } = {};
    (mailer as unknown as { transport: { sendMail: (m: Record<string, unknown>) => Promise<{ messageId: string }> } }).transport.sendMail = async (m) => { spy.sent = m; return { messageId: 'x' }; };
    await mailer.send({ to: 'ada@example.com', subject: 'Verify your email', text: 'link' });
    expect(spy.sent).toMatchObject({ from: 'NiansMail <hello@example.com>', to: 'ada@example.com', subject: 'Verify your email', text: 'link' });
  });
  it('strips line breaks from subjects so user-controlled names cannot inject headers', async () => {
    const mailer = new SmtpMailer(config, nodemailer.createTransport({ jsonTransport: true }));
    let subject = '';
    (mailer as unknown as { transport: { sendMail: (m: { subject: string }) => Promise<{ messageId: string }> } }).transport.sendMail = async (m) => { subject = m.subject; return { messageId: 'x' }; };
    await mailer.send({ to: 'a@b.co', subject: 'Eve invited you\r\nBcc: victim@example.com', text: 't' });
    expect(subject).toBe('Eve invited you Bcc: victim@example.com');
    expect(subject).not.toMatch(/[\r\n]/);
  });
  it('lets provider errors reach the caller (which logs them)', async () => {
    const mailer = new SmtpMailer(config, nodemailer.createTransport({ jsonTransport: true }));
    (mailer as unknown as { transport: { sendMail: () => Promise<never> } }).transport.sendMail = async () => { throw new Error('550 sender not verified'); };
    await expect(mailer.send({ to: 'a@b.co', subject: 's', text: 't' })).rejects.toThrow('550');
  });
});
