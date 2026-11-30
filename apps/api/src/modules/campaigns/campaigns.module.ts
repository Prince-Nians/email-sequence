import { Module } from '@nestjs/common';
import { MembershipGuard } from '../workspaces/membership.guard';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';

@Module({ controllers: [CampaignsController], providers: [CampaignsService, MembershipGuard], exports: [CampaignsService] })
export class CampaignsModule {}
