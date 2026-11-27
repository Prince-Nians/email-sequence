import type { Request } from 'express';
import { loadConfig } from './config';
import { safeEqual } from './tokens';

/**
 * The address used for rate limiting and audit. Only the web app's proxy handler may state the client IP,
 * and it proves it with PROXY_SECRET; any other caller (including one spoofing X-Forwarded-For) is identified
 * by the socket address. There is deliberately no "trust proxy": forwarded headers are never believed on their own.
 */
export function clientIp(req: Pick<Request, 'headers' | 'socket'>): string {
  const secret = loadConfig().PROXY_SECRET;
  const proof = req.headers['x-nm-proxy-secret'];
  const claimed = req.headers['x-nm-client-ip'];
  if (secret && typeof proof === 'string' && typeof claimed === 'string' && safeEqual(proof, secret)) {
    return claimed.slice(0, 64);
  }
  return req.socket.remoteAddress ?? 'unknown';
}
