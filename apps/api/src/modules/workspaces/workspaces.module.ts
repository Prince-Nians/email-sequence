import { Module } from '@nestjs/common';
import { InvitationsController, WorkspacesController } from './workspaces.controller';
import { MembershipGuard } from './membership.guard';
import { WorkspacesService } from './workspaces.service';

@Module({ controllers: [WorkspacesController, InvitationsController], providers: [WorkspacesService, MembershipGuard], exports: [WorkspacesService] })
export class WorkspacesModule {}
