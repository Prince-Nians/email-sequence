import { Module } from '@nestjs/common';
import { MembershipGuard } from '../workspaces/membership.guard';
import { TemplatesController } from './templates.controller';
import { TemplatesService } from './templates.service';

@Module({ controllers: [TemplatesController], providers: [TemplatesService, MembershipGuard], exports: [TemplatesService] })
export class TemplatesModule {}
