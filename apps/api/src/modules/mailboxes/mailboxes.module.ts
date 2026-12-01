import { Module } from '@nestjs/common';
import { MembershipGuard } from '../workspaces/membership.guard';
import { MailProvider, SmtpImapProvider } from './mail-provider';
import { MailboxesController } from './mailboxes.controller';
import { MailboxesService } from './mailboxes.service';
import { OAuthClient } from './oauth-client';
import { OAuthController } from './oauth.controller';
import { OAuthFlowService } from './oauth-flow.service';

@Module({
  // OAuthController first: its fixed path (.../mailboxes/oauth) must be matched before the mailbox controller's :mid routes.
  controllers: [OAuthController, MailboxesController],
  providers: [MailboxesService, OAuthClient, OAuthFlowService, MembershipGuard, { provide: MailProvider, useClass: SmtpImapProvider }],
  exports: [MailboxesService],
})
export class MailboxesModule {}
