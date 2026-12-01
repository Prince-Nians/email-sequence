import { Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, PipeTransform, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { isOAuthProvider, type OAuthProvider, type OAuthResult } from '@niansmail/shared';
import { clientIp } from '../../common/client-ip';
import { SESSION_COOKIE, SessionService } from '../auth/session.service';
import { SessionGuard, type AuthedRequest } from '../auth/session.guard';
import { MembershipGuard, RequirePermission, type MemberRequest } from '../workspaces/membership.guard';
import { OAuthClient } from './oauth-client';
import { OAuthFlowService } from './oauth-flow.service';

const uuid = new ParseUUIDPipe({ errorHttpStatusCode: 404 });
class ProviderPipe implements PipeTransform<string, OAuthProvider> {
  transform(v: string): OAuthProvider {
    if (!isOAuthProvider(v)) throw new NotFoundException('Unknown sign-in provider.');
    return v;
  }
}
const provider = new ProviderPipe();

/**
 * Where the sign-in window is sent when it is done. The address carries only a signed value (`r`) that the page reads back from
 * the server, or the fixed reason `e=session`; never wording, so a link cannot be made to say anything on our domain.
 */
export function resultUrl(webOrigin: string, q: { r: string } | { e: 'session' }): string {
  return `${webOrigin}/oauth/done?${new URLSearchParams(q).toString()}`;
}

@Controller()
export class OAuthController {
  constructor(private readonly flow: OAuthFlowService, private readonly oauth: OAuthClient, private readonly sessions: SessionService) {}

  /** Which sign-in buttons can work on this server. Read by every role that can see mailboxes. */
  @Get('workspaces/:id/mailboxes/oauth') @UseGuards(SessionGuard, MembershipGuard) @RequirePermission('campaign:read')
  availability() { return { data: this.flow.availability() }; }

  /** Returns the address to send the sign-in window to. Nothing is saved yet. */
  @Post('workspaces/:id/mailboxes/oauth/:provider/start') @HttpCode(200) @UseGuards(SessionGuard, MembershipGuard) @RequirePermission('mailbox:manage')
  async start(@Param('id', uuid) id: string, @Param('provider', provider) p: OAuthProvider, @Req() req: MemberRequest) {
    return { data: await this.flow.start(id, { userId: req.auth.userId, ip: clientIp(req) }, p) };
  }

  /**
   * Where Google or Microsoft sends the browser back. It is a plain page load, so the answer is a redirect to a small web page
   * that tells the window that opened the sign-in, not JSON. It needs the person's session cookie, and the signed state must
   * name the same person who started the sign-in.
   */
  @Get('oauth/:provider/callback')
  async callback(@Param('provider', provider) p: OAuthProvider, @Query() query: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    const session = token ? await this.sessions.resolve(token) : null;
    res.setHeader('Cache-Control', 'no-store');
    if (!session) { res.redirect(302, resultUrl(this.oauth.settings.webOrigin, { e: 'session' })); return; }
    const result = await this.flow.callback(session.userId, p, { code: query.code, state: query.state, error: query.error }, clientIp(req));
    res.redirect(302, resultUrl(this.oauth.settings.webOrigin, { r: this.flow.signResult(session.userId, result) }));
  }

  /** What the sign-in window should show. Only the person who finished the sign-in can read it, for five minutes. */
  @Get('oauth/result') @UseGuards(SessionGuard)
  result(@Query('r') r: unknown, @Req() req: AuthedRequest) {
    const out = this.flow.readResult(req.auth.userId, r);
    if (!out) throw new NotFoundException('This sign-in result is not valid or has expired.');
    return { data: out };
  }
}
