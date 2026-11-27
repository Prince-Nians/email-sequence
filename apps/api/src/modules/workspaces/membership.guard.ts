import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can, type Permission, type Role } from '@niansmail/shared';
import { PrismaService } from '../../common/prisma.service';
import type { AuthedRequest } from '../auth/session.guard';

export const REQUIRE_PERMISSION = 'nm:permission';
/** Declares the permission a route needs inside the workspace named by the :id param. */
export const RequirePermission = (p: Permission) => SetMetadata(REQUIRE_PERMISSION, p);

export interface MemberRequest extends AuthedRequest { membership: { workspaceId: string; role: Role } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tenant boundary. Runs after SessionGuard. The workspace id comes from the URL, but access is decided by the
 * caller's membership row, never by anything the client claims. Non-members get 404, so existence is not leaked.
 */
@Injectable()
export class MembershipGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<MemberRequest>();
    const raw = req.params.id;
    const workspaceId = typeof raw === 'string' ? raw : '';
    if (!UUID.test(workspaceId)) throw new NotFoundException('Workspace not found.');
    const m = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: req.auth.userId } } });
    if (!m) throw new NotFoundException('Workspace not found.');
    const needed = this.reflector.get<Permission | undefined>(REQUIRE_PERMISSION, ctx.getHandler());
    if (needed && !can(m.role, needed)) throw new ForbiddenException('You do not have permission to do this.');
    req.membership = { workspaceId, role: m.role };
    return true;
  }
}
