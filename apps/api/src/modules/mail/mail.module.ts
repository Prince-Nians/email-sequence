import { Global, Module } from '@nestjs/common';
import { DevController } from './dev.controller';
import { DevMailer, Mailer } from './mailer';

/** Opt-in only: an unset or mistyped environment must never expose emails (reset links) to the public. */
export const devOutboxEnabled = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.ENABLE_DEV_OUTBOX === '1' && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test');

@Global()
@Module({
  controllers: devOutboxEnabled() ? [DevController] : [],
  providers: [DevMailer, { provide: Mailer, useExisting: DevMailer }],
  exports: [Mailer, DevMailer],
})
export class MailModule {}
