import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/server.js';
import {
  buildSeoHeadExtra,
  buildSitemapXml,
  extractVerificationToken,
  renderSeoHtml,
  sanitizeGaMeasurementId,
  sanitizeIndexNowKey,
  sanitizeVerificationFilename,
  SEO_LANDING_PAGES,
} from '../src/utils/seo.js';

test('extractVerificationToken extracts clean tokens and rejects unsafe input', () => {
  assert.equal(extractVerificationToken('abcDEF123456_xyz-99'), 'abcDEF123456_xyz-99');
  assert.equal(
    extractVerificationToken('<meta name="google-site-verification" content="Token_12345678" />'),
    'Token_12345678'
  );
  assert.equal(extractVerificationToken('<script>alert(1)</script>'), null);
});

test('sanitizeGaMeasurementId and sanitizeVerificationFilename validate strictly', () => {
  assert.equal(sanitizeGaMeasurementId('g-abc123xyz'), 'G-ABC123XYZ');
  assert.equal(sanitizeGaMeasurementId('UA-12345-1'), null);
  assert.equal(sanitizeGaMeasurementId('G-123"><script>'), null);

  assert.equal(sanitizeVerificationFilename('google1a2b3c4d5e6f.html'), 'google1a2b3c4d5e6f.html');
  assert.equal(sanitizeVerificationFilename('../secret.html'), null);
});

test('buildSeoHeadExtra and renderSeoHtml inject SEO tags cleanly', () => {
  const extra = buildSeoHeadExtra({
    googleSiteVerification: 'VerifyToken12345',
    gaMeasurementId: 'G-TEST12345',
  });
  assert.match(extra, /<meta name="google-site-verification" content="VerifyToken12345" \/>/);
  assert.match(extra, /gtag\/js\?id=G-TEST12345/);

  const html = renderSeoHtml('<link rel="canonical" href="{{SITE_URL}}/" />\n{{SEO_HEAD_EXTRA}}', 'https://example.com/', {
    googleSiteVerification: 'VerifyToken12345',
  });
  assert.match(html, /href="https:\/\/example\.com\/"/);
  assert.match(html, /content="VerifyToken12345"/);
});

test('Server renders dynamic Google Search Console & GA4 tags and verification file', async () => {
  const prevSiteUrl = process.env.SITE_URL;
  const prevVerify = process.env.GOOGLE_SITE_VERIFICATION;
  const prevGa = process.env.GA_MEASUREMENT_ID;
  const prevFile = process.env.GOOGLE_VERIFICATION_FILE;

  process.env.SITE_URL = 'https://taivideonhanh.example';
  process.env.GOOGLE_SITE_VERIFICATION = 'MyGscToken12345';
  process.env.GA_MEASUREMENT_ID = 'G-ABC987654';
  process.env.GOOGLE_VERIFICATION_FILE = 'googleabcdef123456.html';

  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.match(html, /<link rel="canonical" href="https:\/\/taivideonhanh\.example\/" \/>/);
    assert.match(html, /<meta name="google-site-verification" content="MyGscToken12345" \/>/);
    assert.match(html, /https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-ABC987654/);

    const verifyFileRes = await fetch(`${base}/googleabcdef123456.html`);
    assert.equal(verifyFileRes.status, 200);
    assert.equal(await verifyFileRes.text(), 'google-site-verification: googleabcdef123456.html');

    const healthRes = await fetch(`${base}/api/health`);
    const health = (await healthRes.json()) as {
      seoConfigured: { searchConsole: boolean; analytics: boolean };
    };
    assert.deepEqual(health.seoConfigured, { searchConsole: true, analytics: true });
  } finally {
    if (prevSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = prevSiteUrl;
    if (prevVerify === undefined) delete process.env.GOOGLE_SITE_VERIFICATION;
    else process.env.GOOGLE_SITE_VERIFICATION = prevVerify;
    if (prevGa === undefined) delete process.env.GA_MEASUREMENT_ID;
    else process.env.GA_MEASUREMENT_ID = prevGa;
    if (prevFile === undefined) delete process.env.GOOGLE_VERIFICATION_FILE;
    else process.env.GOOGLE_VERIFICATION_FILE = prevFile;

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Multi-page SEO routes, sitemap.xml, and IndexNow verification work properly', async () => {
  const prevSiteUrl = process.env.SITE_URL;
  const prevIndexNow = process.env.INDEXNOW_KEY;

  process.env.SITE_URL = 'https://taivideonhanh.example';
  process.env.INDEXNOW_KEY = 'a1b2c3d4e5f67890abcd1234ef567890';

  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    for (const page of SEO_LANDING_PAGES) {
      const res = await fetch(`${base}${page.path}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      const expectedCanonical =
        page.path === '/' ? 'https://taivideonhanh.example/' : `https://taivideonhanh.example${page.path}`;
      assert.match(html, new RegExp(`<link rel="canonical" href="${expectedCanonical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" \\/>`));
      assert.match(html, new RegExp(`data-default-platform="${page.platformHint}"`));
    }

    const sitemapRes = await fetch(`${base}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    const sitemapXml = await sitemapRes.text();
    assert.match(sitemapXml, /https:\/\/taivideonhanh\.example\/tai-video-facebook/);
    assert.match(sitemapXml, /https:\/\/taivideonhanh\.example\/tai-video-tiktok-khong-logo/);
    assert.match(sitemapXml, /https:\/\/taivideonhanh\.example\/tai-video-instagram/);
    assert.match(sitemapXml, /https:\/\/taivideonhanh\.example\/tach-nhac-mp3/);

    assert.equal(sanitizeIndexNowKey('invalid key!'), null);
    const indexNowRes = await fetch(`${base}/a1b2c3d4e5f67890abcd1234ef567890.txt`);
    assert.equal(indexNowRes.status, 200);
    assert.equal(await indexNowRes.text(), 'a1b2c3d4e5f67890abcd1234ef567890');

    const builtXml = buildSitemapXml('https://taivideonhanh.example', '2026-11-11');
    assert.match(builtXml, /<lastmod>2026-11-11<\/lastmod>/);
  } finally {
    if (prevSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = prevSiteUrl;
    if (prevIndexNow === undefined) delete process.env.INDEXNOW_KEY;
    else process.env.INDEXNOW_KEY = prevIndexNow;

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
