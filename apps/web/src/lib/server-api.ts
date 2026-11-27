import type { MeResponse } from '@niansmail/shared';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { API_URL, logApiUnreachable } from './api-target';

/** The API did not answer at all (not deployed, wrong `API_URL`, or down), as opposed to answering with an error. */
export class ApiUnreachableError extends Error {
  constructor(path: string) { super(`The API could not be reached for ${path}. Check that it is running and that API_URL points at it.`); }
}

/** Server-side GET that forwards the visitor's cookies. Returns null when not logged in or not found. */
export async function serverApi<T>(path: string): Promise<T | null> {
  const cookie = (await cookies()).toString();
  let res: Response;
  try { res = await fetch(`${API_URL}/api/v1${path}`, { headers: { cookie }, cache: 'no-store' }); }
  catch (err) { logApiUnreachable('A server-rendered page', err); throw new ApiUnreachableError(path); }
  if (res.status === 401 || res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`API ${path} failed with ${res.status}`);
  return ((await res.json()) as { data: T }).data;
}

/** The current user, once per request. Throws when the API is unreachable, so protected pages show the error page. */
export const getMe = cache(() => serverApi<MeResponse>('/me'));

/**
 * For public pages (log in, sign up) that only skip ahead when someone is already signed in. If the API is
 * unreachable they still render the form; submitting it then shows the proxy's "server could not be reached" message.
 */
export async function getMeIfReachable(): Promise<MeResponse | null> {
  try { return await getMe(); }
  catch (e) { if (e instanceof ApiUnreachableError) return null; throw e; }
}
