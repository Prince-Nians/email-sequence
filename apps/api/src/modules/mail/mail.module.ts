import { Global, Module } from '@nestjs/common';
import { loadConfig } from '../../common/config';
import { DevController } from './dev.controller';
import { DevMailer, Mailer } from './mailer';
import { SmtpMailer } from './smtp-mailer';

/** Opt-in only: an unset or mistyped environment must never expose emails (reset links) to the public. */
export const devOutboxEnabled = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENABLE_DEV_OUTBOX === '1' && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test');

@Global()
@Module({
  controllers: devOutboxEnabled() ? [DevController] : [],
  providers: [
    DevMailer,
    { provide: Mailer, useFactory: (dev: DevMailer) => { const c = loadConfig(); return c.MAIL_TRANSPORT === 'smtp' ? new SmtpMailer(c) : dev; }, inject: [DevMailer] },
  ],
  exports: [Mailer, DevMailer],
})
export class MailModule {}
