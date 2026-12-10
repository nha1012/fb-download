import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/server.js';
import { AppError } from '../src/types.js';
import { TtlCache } from '../src/utils/cache.js';
import { createRateLimiter } from '../src/utils/rateLimit.js';
import { ConcurrencyLimiter } from '../src/utils/semaphore.js';

test('TtlCache stores, returns, expires, and evicts oldest entries', async () => {
  const cache = new TtlCache<string>(2, 40);
  cache.set('a', '1');
  cache.set('b', '2');
  assert.equal(cache.get('a'), '1'); // refreshes 'a' -> 'b' is oldest
  cache.set('c', '3');
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), '1');
  assert.equal(cache.get('c'), '3');

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(cache.get('a'), undefined);
});

test('ConcurrencyLimiter caps active tasks and rejects excess queue', async () => {
  const limiter = new ConcurrencyLimiter(1, 1);
  let releaseFirst!: () => void;
  const firstHold = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const p1 = limiter.run(() => firstHold);
  const p2 = limiter.run(async () => 'queued-ok');
  await assert.rejects(
    limiter.run(async () => 'overflow'),
    (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.code === 'MUX_BUSY'
  );

  releaseFirst();
  await p1;
  assert.equal(await p2, 'queued-ok');
});

test('SEO endpoints /robots.txt and /sitemap.xml return valid responses', async () => {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const robots = await fetch(`${base}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsText = await robots.text();
    assert.match(robotsText, /Disallow: \/api\//);
    assert.match(robotsText, /Sitemap: https?:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);

    const sitemap = await fetch(`${base}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    const sitemapXml = await sitemap.text();
    assert.match(sitemapXml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.match(sitemapXml, /<loc>https?:\/\/127\.0\.0\.1:\d+\/<\/loc>/);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Rate limiter isolates buckets using CF-Connecting-IP header', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 1,
    message: 'Too many requests',
  });

  const makeReq = (cfIp: string) =>
    ({
      headers: { 'cf-connecting-ip': cfIp },
      ip: '172.70.0.1',
      socket: { remoteAddress: '172.70.0.1' },
    }) as never;

  const makeRes = () => {
    const res = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      body: undefined as unknown,
      setHeader(k: string, v: string) {
        res.headers[k] = v;
      },
      status(code: number) {
        res.statusCode = code;
        return res;
      },
      json(payload: unknown) {
        res.body = payload;
        return res;
      },
    };
    return res;
  };

  let passedA1 = false;
  limiter(makeReq('1.1.1.1'), makeRes() as never, () => {
    passedA1 = true;
  });
  assert.equal(passedA1, true);

  let passedB1 = false;
  limiter(makeReq('2.2.2.2'), makeRes() as never, () => {
    passedB1 = true;
  });
  assert.equal(passedB1, true);

  const resA2 = makeRes();
  let passedA2 = false;
  limiter(makeReq('1.1.1.1'), resA2 as never, () => {
    passedA2 = true;
  });
  assert.equal(passedA2, false);
  assert.equal(resA2.statusCode, 429);
});
