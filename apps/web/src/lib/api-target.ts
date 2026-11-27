/**
 * Where the web app sends API requests, and a log-safe description of why a request to it failed.
 * The host and the error code are not secrets; no path, query, header or cookie is ever included.
 */
const LOCAL_DEFAULT = 'http://localhost:4000';

/** Forgives the usual typing slips in an environment variable: spaces, a trailing slash, or a pasted `/api/v1`. */
export function normalizeApiUrl(raw: string | undefined): string {
  const v = (raw ?? '').trim().replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '').replace(/\/+$/, '');
  return v || LOCAL_DEFAULT;
}

export function describeApiTarget(raw: string | undefined): string {
  if (!raw?.trim()) return 'API_URL is not set, so the localhost default is being used';
  try { return new URL(normalizeApiUrl(raw)).origin; } catch { return 'API_URL is not a valid URL (it needs https:// at the start)'; }
}

export const API_URL = normalizeApiUrl(process.env.API_URL);

export function logApiUnreachable(where: string, err: unknown): void {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  console.error(`${where} could not reach the API`, { target: describeApiTarget(process.env.API_URL), reason: e?.cause?.code ?? e?.cause?.message ?? e?.name ?? 'unknown', message: String(e?.message ?? '').slice(0, 120) });
}
