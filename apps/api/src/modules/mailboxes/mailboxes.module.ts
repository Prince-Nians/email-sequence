import { Module } from '@nestjs/common';
import { MembershipGuard } from '../workspaces/membership.guard';
import { MailProvider, SmtpImapProvider } from './mail-provider';
import { MailboxesController } from './mailboxes.controller';
import { MailboxesService } from './mailboxes.service';

@Module({
  controllers: [MailboxesController],
  providers: [MailboxesService, MembershipGuard, { provide: MailProvider, useClass: SmtpImapProvider }],
  exports: [MailboxesService],
})
export class MailboxesModule {}
