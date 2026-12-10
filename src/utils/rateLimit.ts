import type { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/** Extracts client IP cleanly, honoring Cloudflare proxy headers when present. */
export function resolveClientIp(req: Request): string {
  const cfHeader = req.headers['cf-connecting-ip'];
  const cfIp =
    typeof cfHeader === 'string'
      ? cfHeader.split(',')[0].trim()
      : Array.isArray(cfHeader)
        ? cfHeader[0]?.trim() || ''
        : '';
  return cfIp || req.ip || req.socket.remoteAddress || 'unknown';
}

/** Creates an in-memory per-IP rate limiter middleware. */
export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();

  // Periodically prune expired buckets to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now >= bucket.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 30_000));
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = resolveClientIp(req);
    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || now >= existing.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(options.max - 1));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.max - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: options.message,
        },
      });
      return;
    }

    next();
  };
}
