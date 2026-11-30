import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Campaign } from '@prisma/client';
import {
  MAX_CAMPAIGNS_PER_WORKSPACE, measureSteps, type CampaignDto, type CampaignSummaryDto, type SaveCampaignInput, type StepInput,
} from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';

export interface Actor { userId: string; ip?: string | null }

const asSteps = (v: Prisma.JsonValue): StepInput[] => (Array.isArray(v) ? (v as unknown as StepInput[]) : []);

export function toDto(c: Campaign): CampaignDto {
  return {
    id: c.id, name: c.name, status: c.status, steps: asSteps(c.steps), mailboxId: c.mailboxId, version: c.version,
    settings: (c.settings as CampaignDto['settings']) ?? null, trigger: (c.trigger as CampaignDto['trigger']) ?? null,
    createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
  };
}

const countEmails = (steps: StepInput[]): number => steps.reduce((n, s) => n + (s.type === 'email' ? 1 : 0) + countEmails(s.yes ?? []) + countEmails(s.no ?? []), 0);

/** Saved campaign drafts. Every query is scoped to the workspace; a draft never runs anything. */
@Injectable()
export class CampaignsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(workspaceId: string): Promise<CampaignSummaryDto[]> {
    const rows = await this.prisma.campaign.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: MAX_CAMPAIGNS_PER_WORKSPACE });
    return rows.map((c) => {
      const steps = asSteps(c.steps);
      return { id: c.id, name: c.name, status: c.status, stepCount: measureSteps(steps).count, emailCount: countEmails(steps), mailboxId: c.mailboxId, updatedAt: c.updatedAt.toISOString() };
    });
  }

  private async find(workspaceId: string, id: string): Promise<Campaign> {
    const c = await this.prisma.campaign.findFirst({ where: { id, workspaceId, deletedAt: null } });
    if (!c) throw new NotFoundException('Campaign not found.');
    return c;
  }

  async get(workspaceId: string, id: string): Promise<CampaignDto> { return toDto(await this.find(workspaceId, id)); }

  /** A campaign may only send from a mailbox of its own workspace. */
  private async assertMailbox(workspaceId: string, mailboxId: string | null) {
    if (!mailboxId) return;
    const m = await this.prisma.mailbox.findFirst({ where: { id: mailboxId, workspaceId, deletedAt: null }, select: { id: true } });
    if (!m) throw new BadRequestException('Choose one of this workspace\'s mailboxes.');
  }

  async create(workspaceId: string, actor: Actor, input: SaveCampaignInput): Promise<CampaignDto> {
    if ((await this.prisma.campaign.count({ where: { workspaceId, deletedAt: null } })) >= MAX_CAMPAIGNS_PER_WORKSPACE) {
      throw new BadRequestException(`A workspace can have up to ${MAX_CAMPAIGNS_PER_WORKSPACE} campaigns. Delete ones you no longer need first.`);
    }
    await this.assertMailbox(workspaceId, input.mailboxId);
    const row = await this.prisma.campaign.create({
      data: {
        workspaceId, name: input.name, steps: input.steps as unknown as Prisma.InputJsonValue, createdBy: actor.userId, mailboxId: input.mailboxId,
        settings: input.settings === null ? Prisma.DbNull : (input.settings as Prisma.InputJsonValue),
        trigger: input.trigger === null ? Prisma.DbNull : (input.trigger as Prisma.InputJsonValue),
      },
    });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'campaign.created', targetType: 'campaign', targetId: row.id, ip: actor.ip });
    return toDto(row);
  }

  /** Saves over the version the editor loaded. If someone else saved in between, nothing is overwritten. */
  async update(workspaceId: string, actor: Actor, id: string, input: SaveCampaignInput): Promise<CampaignDto> {
    if (input.version === undefined) throw new BadRequestException('Say which version you loaded so a newer save is not overwritten.');
    await this.assertMailbox(workspaceId, input.mailboxId);
    const r = await this.prisma.campaign.updateMany({
      where: { id, workspaceId, deletedAt: null, version: input.version },
      data: {
        name: input.name, steps: input.steps as unknown as Prisma.InputJsonValue, mailboxId: input.mailboxId, version: { increment: 1 },
        settings: input.settings === null ? Prisma.DbNull : (input.settings as Prisma.InputJsonValue),
        trigger: input.trigger === null ? Prisma.DbNull : (input.trigger as Prisma.InputJsonValue),
      },
    });
    if (r.count === 0) {
      await this.find(workspaceId, id); // 404 when it does not exist (or is another workspace's)
      throw new ConflictException('This campaign was saved from somewhere else since you opened it. Reload it to see the latest version.');
    }
    return this.get(workspaceId, id);
  }

  async remove(workspaceId: string, actor: Actor, id: string): Promise<void> {
    await this.find(workspaceId, id);
    await this.prisma.campaign.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'campaign.deleted', targetType: 'campaign', targetId: id, ip: actor.ip });
  }
}
