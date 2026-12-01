import type { MailSecurity, OAuthProvider } from '@niansmail/shared';

export interface MailTarget { host: string; port: number; security: MailSecurity }
export interface OAuthProviderDef {
  /** What the sign-in page asks for. Mail access over SMTP and IMAP is the point; the rest is how we learn which address signed in. */
  scopes: string[];
  /** Scopes the person must leave ticked. Both providers let a person untick individual permissions on the consent screen. */
  requiredScopes: string[];
  /** Extra query parameters on the sign-in address. */
  authParams: Record<string, string>;
  smtp: MailTarget;
  imap: MailTarget;
  endpoints: (tenant: string) => { authorize: string; token: string };
}

/**
 * Written from the providers' public documentation, not re-checked against their consoles today. The connection check that
 * follows every sign-in is what proves the servers and scopes work for a real account.
 *
 * Google: the full-mail scope is what IMAP and SMTP sign-in with a token needs. It is a "restricted" scope, so for use beyond
 * test users the app must pass Google's verification review (see INTEGRATIONS.md). `access_type=offline` with `prompt=consent`
 * makes Google return a refresh token every time, which is what lets mail go out later without the person present.
 *
 * Microsoft: IMAP.AccessAsUser.All and SMTP.Send on the Outlook resource, plus offline_access for the refresh token. Work
 * accounts also need an administrator to have SMTP sign-in switched on for the mailbox.
 */
export const OAUTH_DEFS: Record<OAuthProvider, OAuthProviderDef> = {
  google: {
    scopes: ['openid', 'email', 'profile', 'https://mail.google.com/'],
    requiredScopes: ['https://mail.google.com/'],
    authParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false' },
    smtp: { host: 'smtp.gmail.com', port: 465, security: 'ssl' },
    imap: { host: 'imap.gmail.com', port: 993, security: 'ssl' },
    endpoints: () => ({ authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' }),
  },
  microsoft: {
    scopes: ['openid', 'email', 'profile', 'offline_access', 'https://outlook.office.com/IMAP.AccessAsUser.All', 'https://outlook.office.com/SMTP.Send'],
    requiredScopes: ['IMAP.AccessAsUser.All', 'SMTP.Send'],
    authParams: { prompt: 'select_account' },
    smtp: { host: 'smtp.office365.com', port: 587, security: 'starttls' },
    imap: { host: 'outlook.office365.com', port: 993, security: 'ssl' },
    endpoints: (tenant) => ({
      authorize: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
      token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    }),
  },
};

/** True when every required scope appears in what was granted. A scope is matched by its full name or by the part after the last slash. */
export function hasRequiredScopes(granted: string | undefined, required: string[]): boolean {
  if (granted === undefined) return true; // the provider did not say; the connection check that follows proves what works
  const have = granted.split(/\s+/).filter(Boolean).map((s) => s.toLowerCase());
  return required.every((r) => {
    const want = r.toLowerCase();
    return have.some((h) => h === want || h.endsWith(`/${want}`));
  });
}
