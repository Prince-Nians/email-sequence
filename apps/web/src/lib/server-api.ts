import type { MeResponse } from '@niansmail/shared';
import { cookies } from 'next/headers';
import { cache } from 'react';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** Server-side GET that forwards the visitor's cookies. Returns null when not logged in or not found. */
export async function serverApi<T>(path: string): Promise<T | null> {
  const cookie = (await cookies()).toString();
  const res = await fetch(`${API_URL}/api/v1${path}`, { headers: { cookie }, cache: 'no-store' });
  if (res.status === 401 || res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`API ${path} failed with ${res.status}`);
  return ((await res.json()) as { data: T }).data;
}

/** The current user, once per request. */
export const getMe = cache(() => serverApi<MeResponse>('/me'));
