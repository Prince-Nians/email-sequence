import { Module } from '@nestjs/common';
import { ImportsService } from './imports.service';
import { LeadMetaService } from './lead-meta.service';
import { LeadsExportService } from './leads-export.service';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { MembershipGuard } from '../workspaces/membership.guard';

@Module({
  controllers: [LeadsController],
  providers: [LeadsService, LeadMetaService, LeadsExportService, ImportsService, MembershipGuard],
  exports: [LeadsService],
})
export class LeadsModule {}
