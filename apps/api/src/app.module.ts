import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { AuthModule } from './modules/auth/auth.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { ChannelConnectionsModule } from './modules/channel-connections/channel-connections.module';
import { HealthModule } from './modules/health/health.module';
import { LeadsModule } from './modules/leads/leads.module';
import { MailModule } from './modules/mail/mail.module';
import { MailboxesModule } from './modules/mailboxes/mailboxes.module';
import { TemplatesModule } from './modules/templates/templates.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
        // Log what is needed to trace a request and nothing more: no headers, and no query string (invitation
        // preview tokens travel there).
        serializers: {
          req: (req: { id: string; method: string; url?: string }) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
        redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
        genReqId: (req) => (req.headers['x-request-id'] as string) ?? crypto.randomUUID(),
      },
    }),
    CommonModule,
    MailModule,
    AuthModule,
    WorkspacesModule,
    LeadsModule,
    MailboxesModule,
    ChannelConnectionsModule,
    CampaignsModule,
    TemplatesModule,
    HealthModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
