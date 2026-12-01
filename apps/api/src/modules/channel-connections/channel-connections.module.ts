import { Module } from '@nestjs/common';
import { MembershipGuard } from '../workspaces/membership.guard';
import { ChannelConnectionsController } from './channel-connections.controller';
import { ChannelConnectionsService } from './channel-connections.service';
import { MyOperatorClient } from './myoperator-client';
import { ChannelSettings, TwilioClient } from './twilio-client';

@Module({
  controllers: [ChannelConnectionsController],
  providers: [ChannelConnectionsService, ChannelSettings, TwilioClient, MyOperatorClient, MembershipGuard],
})
export class ChannelConnectionsModule {}
