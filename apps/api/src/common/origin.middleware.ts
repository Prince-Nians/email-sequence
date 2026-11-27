import type { NextFunction, Request, Response } from 'express';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Browsers always send Origin on cross-origin mutating requests. If it is present it must be one of ours.
 * (Requests without Origin come from non-browser clients and still need a valid session plus CSRF token.)
 */
export function originCheck(allowed: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (MUTATING.has(req.method) && origin && !allowed.includes(origin)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'This origin is not allowed to make requests.' } });
      return;
    }
    next();
  };
}
