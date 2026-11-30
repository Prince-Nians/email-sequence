import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EmailTemplate } from '@prisma/client';
import {
  MAX_TEMPLATES_PER_WORKSPACE, STARTER_TEMPLATES, TEMPLATE_CATEGORIES, type EmailTemplateDto, type EmailTemplateInput, type TemplateCategory,
} from '@niansmail/shared';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../common/prisma.service';

export interface Actor { userId: string; ip?: string | null }

const category = (c: string): TemplateCategory => ((TEMPLATE_CATEGORIES as readonly string[]).includes(c) ? (c as TemplateCategory) : 'Other');

export function toDto(t: EmailTemplate): EmailTemplateDto {
  return { id: t.id, name: t.name, category: category(t.category), subject: t.subject, body: t.body, createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString() };
}

/** Saved email templates. Every query is scoped to the workspace; names are unique there ignoring case. */
@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(workspaceId: string): Promise<EmailTemplateDto[]> {
    const rows = await this.prisma.emailTemplate.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: MAX_TEMPLATES_PER_WORKSPACE });
    return rows.map(toDto);
  }

  private async find(workspaceId: string, id: string): Promise<EmailTemplate> {
    const t = await this.prisma.emailTemplate.findFirst({ where: { id, workspaceId, deletedAt: null } });
    if (!t) throw new NotFoundException('Template not found.');
    return t;
  }

  async get(workspaceId: string, id: string): Promise<EmailTemplateDto> { return toDto(await this.find(workspaceId, id)); }

  private async assertNameFree(workspaceId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.emailTemplate.findFirst({
      where: { workspaceId, deletedAt: null, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true },
    });
    if (clash) throw new ConflictException('A template with that name already exists.');
  }

  private async assertRoom(workspaceId: string, adding = 1) {
    const n = await this.prisma.emailTemplate.count({ where: { workspaceId, deletedAt: null } });
    if (n + adding > MAX_TEMPLATES_PER_WORKSPACE) throw new BadRequestException(`A workspace can have up to ${MAX_TEMPLATES_PER_WORKSPACE} templates. Delete ones you no longer use first.`);
  }

  async create(workspaceId: string, actor: Actor, input: EmailTemplateInput): Promise<EmailTemplateDto> {
    await this.assertNameFree(workspaceId, input.name);
    await this.assertRoom(workspaceId);
    const row = await this.prisma.emailTemplate.create({ data: { workspaceId, createdBy: actor.userId, ...input } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'template.created', targetType: 'template', targetId: row.id, ip: actor.ip });
    return toDto(row);
  }

  async update(workspaceId: string, id: string, input: EmailTemplateInput): Promise<EmailTemplateDto> {
    await this.find(workspaceId, id);
    await this.assertNameFree(workspaceId, input.name, id);
    return toDto(await this.prisma.emailTemplate.update({ where: { id }, data: input }));
  }

  async remove(workspaceId: string, actor: Actor, id: string): Promise<void> {
    await this.find(workspaceId, id);
    await this.prisma.emailTemplate.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'template.deleted', targetType: 'template', targetId: id, ip: actor.ip });
  }

  /** Copies starter templates into the workspace. Ones whose name is already taken are skipped, never overwritten. */
  async addStarters(workspaceId: string, actor: Actor, ids: string[]): Promise<{ added: EmailTemplateDto[]; skipped: string[] }> {
    const wanted = [...new Set(ids)].map((id) => ({ id, starter: STARTER_TEMPLATES.find((s) => s.id === id) }));
    const unknown = wanted.filter((w) => !w.starter).map((w) => w.id);
    if (unknown.length) throw new BadRequestException(`Unknown starter template: ${unknown.join(', ')}.`);

    const existing = await this.prisma.emailTemplate.findMany({ where: { workspaceId, deletedAt: null }, select: { name: true } });
    const taken = new Set(existing.map((t) => t.name.toLowerCase()));
    const fresh = wanted.map((w) => w.starter!).filter((s) => !taken.has(s.name.toLowerCase()));
    await this.assertRoom(workspaceId, fresh.length);

    const added = await this.prisma.$transaction(fresh.map((s) => this.prisma.emailTemplate.create({
      data: { workspaceId, createdBy: actor.userId, name: s.name, category: s.category, subject: s.subject, body: s.body },
    })));
    if (added.length) await this.audit.log({ workspaceId, actorUserId: actor.userId, action: 'template.starters_added', targetType: 'template', ip: actor.ip, metadata: { count: added.length } });
    return { added: added.map(toDto), skipped: wanted.map((w) => w.starter!).filter((s) => taken.has(s.name.toLowerCase())).map((s) => s.name) };
  }
}
