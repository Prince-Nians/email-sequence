import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { safeEqual, sha256 } from '../../common/tokens';
import { SESSION_COOKIE, SessionService } from './session.service';

export type AuthedSession = NonNullable<Awaited<ReturnType<SessionService['resolve']>>>;
export interface AuthedRequest extends Request { auth: AuthedSession }

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Requires a valid session cookie. For mutating requests it also requires an X-CSRF-Token header that
 * matches the hash stored on the session, so a forged cross-site request cannot act as the user.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException('Log in to continue.');
    const session = await this.sessions.resolve(token);
    if (!session) throw new UnauthorizedException('Your session has expired. Log in again.');

    if (MUTATING.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      const value = Array.isArray(header) ? header[0] : header;
      if (!value || !session.csrfHash || !safeEqual(sha256(value), session.csrfHash)) {
        throw new ForbiddenException('Security check failed. Refresh the page and try again.');
      }
    }
    req.auth = session;
    return true;
  }
}

export const CurrentAuth = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthedSession => ctx.switchToHttp().getRequest<AuthedRequest>().auth);
