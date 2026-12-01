import type { NextRequest } from 'next/server';
import { API_URL, logApiUnreachable } from '@/lib/api-target';

/**
 * The browser's only way to reach the API. It keeps cookies first-party and is the one place that states the
 * client's IP to the API (proven with PROXY_SECRET), so rate limits cannot be dodged by spoofing headers.
 *
 * Client IP: behind N trusted proxies/load balancers, it is the address that the outermost trusted proxy
 * recorded, i.e. the Nth entry from the right of X-Forwarded-For. With TRUSTED_PROXY_HOPS=0 (the default,
 * correct when this app faces clients directly, and in local development) forwarded headers are ignored.
 */
export const dynamic = 'force-dynamic';

const SECRET = process.env.PROXY_SECRET;
const HOPS = Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS ?? 0) || 0);

const FORWARD = ['cookie', 'content-type', 'x-csrf-token', 'origin', 'user-agent', 'accept', 'accept-language'];

function clientIp(req: NextRequest): string {
  if (HOPS === 0) return 'direct';
  const parts = (req.headers.get('x-forwarded-for') ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - HOPS] ?? 'unknown';
}

async function handler(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await ctx.params;
  const url = `${API_URL}/api/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;

  const headers = new Headers();
  for (const h of FORWARD) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  // Never pass through client-supplied claims about identity or address.
  if (SECRET) { headers.set('x-nm-proxy-secret', SECRET); headers.set('x-nm-client-ip', clientIp(req)); }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetch(url, { method: req.method, headers, body: hasBody ? await req.arrayBuffer() : undefined, redirect: 'manual', cache: 'no-store' });
  } catch (err) {
    logApiUnreachable('The /api proxy', err); // the browser only gets the generic message below
    return Response.json({ error: { code: 'INTERNAL', message: 'The server could not be reached. Try again in a moment.' } }, { status: 502 });
  }

  const out = new Headers();
  const type = upstream.headers.get('content-type');
  if (type) out.set('content-type', type);
  const disposition = upstream.headers.get('content-disposition'); // file downloads (CSV export) keep their filename
  if (disposition) out.set('content-disposition', disposition);
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);
  // A redirect from the API (the end of a Google or Microsoft sign-in) must reach the browser with its destination. The API
  // sets it, never a client, and it is only passed on for a 3xx answer.
  const location = upstream.headers.get('location');
  if (location && upstream.status >= 300 && upstream.status < 400) out.set('location', location);
  out.set('cache-control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { handler as GET, handler as POST, handler as PATCH, handler as PUT, handler as DELETE };
