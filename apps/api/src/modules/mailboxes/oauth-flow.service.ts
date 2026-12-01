import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { can, emailSchema, OAUTH_PROVIDER_LABEL, type MailboxCheckResult, type OAuthProvider, type OAuthResult } from '@niansmail/shared';
import { loadConfig } from '../../common/config';
import { PrismaService } from '../../common/prisma.service';
import { RateLimiter } from '../../common/rate-limiter';
import { OAuthClient, OAuthError } from './oauth-client';
import { OAUTH_DEFS, hasRequiredScopes } from './oauth-providers';
import { newNonce, pkceChallenge, pkceVerifier, readIdToken, signResult, signState, STATE_TTL_MS, verifyResult, verifyState } from './oauth-state';
import { MailboxesService, type Actor } from './mailboxes.service';

const failed = (provider: OAuthProvider | undefined, message: string): OAuthResult => ({ status: 'failed', provider, message });

/** Strips control characters and caps the length of a name the provider gave us, before it is used as a sender name. */
const cleanName = (raw: string | undefined): string | null => {
  const n = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return n || null;
};

/**
 * "Continue with Google / Microsoft". Two steps: `start` builds the sign-in address (signed, so only this server's own
 * sign-ins come back), and `callback` finishes it when the provider sends the browser back. Every problem a person can cause
 * or fix is answered with plain words for the sign-in window; nothing from the provider's own error text is passed along.
 */
@Injectable()
export class OAuthFlowService {
  private readonly log = new Logger('OAuthFlow');
  private readonly secret = loadConfig().SESSION_SECRET;

  constructor(
    private readonly prisma: PrismaService, private readonly oauth: OAuthClient, private readonly mailboxes: MailboxesService, private readonly limiter: RateLimiter,
  ) {}

  availability() { return this.oauth.availability(); }

  /** The value the sign-in window's address carries, in place of the wording. Only this person can read it back. */
  signResult(userId: string, result: OAuthResult): string { return signResult(this.secret, userId, result); }

  /** The result the sign-in window should show, or null if the value is not ours, not this person's, or too old. */
  readResult(userId: string, token: unknown): OAuthResult | null { return verifyResult(this.secret, token, userId); }

  async start(workspaceId: string, actor: Actor, provider: OAuthProvider): Promise<{ url: string }> {
    const label = OAUTH_PROVIDER_LABEL[provider];
    if (!this.oauth.isConfigured(provider)) {
      throw new ServiceUnavailableException(`${label} sign-in is not set up on this server yet. The person who runs NiansMail needs to add the ${label} app credentials. Until then, connect with an app password.`);
    }
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { emailVerifiedAt: true } });
    if (!user?.emailVerifiedAt) throw new ForbiddenException('Verify your email address before connecting a mailbox. The link was sent when you signed up.');
    this.limiter.check(`oauth-start:user:${actor.userId}`, 20, 600_000);
    const nonce = newNonce();
    const state = signState(this.secret, { u: actor.userId, w: workspaceId, p: provider, n: nonce, e: Date.now() + STATE_TTL_MS });
    return { url: this.oauth.authorizeUrl(provider, state, pkceChallenge(pkceVerifier(this.secret, nonce))) };
  }

  /** Finishes a sign-in. Never throws for anything a person caused; the result says what to show in the sign-in window. */
  async callback(userId: string, provider: OAuthProvider, q: { code?: unknown; state?: unknown; error?: unknown }, ip: string | null): Promise<OAuthResult> {
    const label = OAUTH_PROVIDER_LABEL[provider];
    try {
      this.limiter.check(`oauth-callback:user:${userId}`, 30, 600_000);
      const state = verifyState(this.secret, q.state);
      if (!state || state.p !== provider || state.u !== userId) return failed(provider, 'This sign-in link is not valid or has expired. Close this window and start again from NiansMail.');
      const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: state.w, userId } } });
      if (!member || !can(member.role, 'mailbox:manage')) return failed(provider, 'You no longer have permission to connect mailboxes in this workspace.');

      if (typeof q.error === 'string' && q.error) {
        return q.error === 'access_denied'
          ? { status: 'denied', provider, message: `You chose not to allow access, so nothing was connected.` }
          : failed(provider, `${label} did not complete the sign-in. Close this window and try again.`);
      }
      if (typeof q.code !== 'string' || q.code.length < 1 || q.code.length > 4096) return failed(provider, `${label} did not send back what we need. Close this window and try again.`);

      const tokens = await this.oauth.exchangeCode(provider, q.code, pkceVerifier(this.secret, state.n));
      const def = OAUTH_DEFS[provider];
      if (!tokens.refreshToken) {
        return failed(provider, `${label} did not let NiansMail keep access, so it could not send later without you here. Remove NiansMail from your ${label} account's connected apps and try again.`);
      }
      if (!hasRequiredScopes(tokens.scope, def.requiredScopes)) {
        return failed(provider, `Mail access was not allowed. On the ${label} permission screen, leave the mail permission ticked, then try again.`);
      }
      const claims = readIdToken(tokens.idToken);
      if (provider === 'google' && claims?.emailVerified === false) return failed(provider, 'Google says this email address is not verified, so it cannot be connected.');
      const email = emailSchema.safeParse(claims?.email);
      if (!email.success) return failed(provider, `We could not read your email address from ${label}. Try again, or connect with an app password.`);

      const { mailbox, renewed } = await this.mailboxes.connectOAuth(state.w, { userId, ip }, {
        provider, email: email.data, fromName: cleanName(claims?.name), refreshToken: tokens.refreshToken, accessToken: tokens.accessToken, expiresInSec: tokens.expiresInSec,
      });
      return { status: 'connected', provider, mailbox: mailbox.id, email: mailbox.email, ...(renewed ? { message: 'Signed in again.' } : {}) };
    } catch (e) {
      return this.explain(provider, e);
    }
  }

  private explain(provider: OAuthProvider, e: unknown): OAuthResult {
    const label = OAUTH_PROVIDER_LABEL[provider];
    if (e instanceof OAuthError) {
      return failed(provider, e.kind === 'unreachable'
        ? `We could not reach ${label} to finish the sign-in. Try again in a moment.`
        : `${label} did not accept the sign-in. Close this window and start again from NiansMail.`);
    }
    if (e instanceof BadRequestException) {
      const details = (e.getResponse() as { details?: Partial<MailboxCheckResult> }).details;
      const parts = [details?.smtp && !details.smtp.ok ? `Sending: ${details.smtp.message}` : '', details?.imap && !details.imap.ok ? `Reading replies: ${details.imap.message}` : ''].filter(Boolean);
      return failed(provider, parts.length ? `You signed in, but the mail servers did not accept the connection. ${parts.join(' ')}` : e.message);
    }
    if (e instanceof ConflictException || e instanceof ForbiddenException || e instanceof NotFoundException || e instanceof ServiceUnavailableException || e instanceof HttpException) {
      return failed(provider, e.message);
    }
    this.log.error({ event: 'oauth.callback_failed', provider, err: e instanceof Error ? e.name : 'unknown' }, 'Finishing a sign-in failed unexpectedly.');
    return failed(provider, 'Something went wrong while finishing the sign-in. Close this window and try again.');
  }
}
