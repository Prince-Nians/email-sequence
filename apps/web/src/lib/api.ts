import type { ApiErrorBody } from '@niansmail/shared';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
  /** Field-level messages keyed by field name, for forms. */
  get fields(): Record<string, string> {
    // Validation errors carry a list of { path, message }; other errors may carry a different shape (for example a mailbox check result).
    return Array.isArray(this.details) ? Object.fromEntries((this.details as { path: string; message: string }[]).map((d) => [d.path, d.message])) : {};
  }
}

const csrfToken = (): string | undefined => {
  const raw = document.cookie.split('; ').find((c) => c.startsWith('nm_csrf='));
  return raw ? decodeURIComponent(raw.slice('nm_csrf='.length)) : undefined;
};

/** Browser-side call to the API. Sends the CSRF token on writes; throws ApiError with the server's message. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const token = method === 'GET' ? undefined : csrfToken();
  if (token) headers['x-csrf-token'] = token;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers, credentials: 'same-origin', body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.');
  }
  const json = (await res.json().catch(() => null)) as ({ data?: T } & Partial<ApiErrorBody>) | null;
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'INTERNAL', json?.error?.message ?? 'Something went wrong. Try again.', json?.error?.details);
  return json?.data as T;
}

/**
 * Only same-site relative paths are allowed as a post-login destination (prevents open redirects).
 * Browsers silently drop tabs and newlines inside URLs, so "/\t/evil.com" would become "//evil.com":
 * anything containing control characters, spaces or backslashes is refused, then the result is parsed
 * against a fixed origin and must stay on it.
 */
export function safeNext(next: string | string[] | undefined, fallback = '/dashboard'): string {
  const v = Array.isArray(next) ? next[0] : next;
  if (!v || v.length > 500 || /[\u0000-\u0020\u007f\\]/.test(v) || !v.startsWith('/') || v.startsWith('//')) return fallback;
  try {
    const u = new URL(v, 'http://localhost');
    return u.origin === 'http://localhost' ? u.pathname + u.search + u.hash : fallback;
  } catch { return fallback; }
}
