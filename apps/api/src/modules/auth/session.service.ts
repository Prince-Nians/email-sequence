import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { loadConfig } from '../../common/config';
import { PrismaService } from '../../common/prisma.service';
import { randomToken, sha256 } from '../../common/tokens';

export const SESSION_COOKIE = 'nm_session';
export const CSRF_COOKIE = 'nm_csrf';
const SESSION_DAYS = 30;
const TOUCH_AFTER_MS = 5 * 60 * 1000;
const IDLE_DAYS = 14;

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates a session. A fresh token every login also prevents session fixation. */
  async create(userId: string, meta: { ip?: string | null; userAgent?: string | null }, activeWorkspaceId: string | null = null) {
    const token = randomToken();
    const csrf = randomToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
    const session = await this.prisma.session.create({
      data: { userId, tokenHash: sha256(token), csrfHash: sha256(csrf), activeWorkspaceId, expiresAt, ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null },
    });
    return { session, token, csrf, expiresAt };
  }

  async resolve(token: string) {
    const session = await this.prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.disabledAt) return null;
    if (Date.now() - session.lastSeenAt.getTime() > IDLE_DAYS * 86_400_000) return null; // idle expiry
    if (Date.now() - session.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }
    return session;
  }

  revoke(sessionId: string) {
    return this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  revokeAllForUser(userId: string) {
    return this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  setCookies(res: Response, token: string, csrf: string, expiresAt: Date) {
    const secure = loadConfig().NODE_ENV === 'production';
    res.cookie(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', expires: expiresAt });
    // Readable by the page on purpose: it is echoed back in X-CSRF-Token and checked against the session.
    res.cookie(CSRF_COOKIE, csrf, { httpOnly: false, secure, sameSite: 'lax', path: '/', expires: expiresAt });
  }

  clearCookies(res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
  }
}
