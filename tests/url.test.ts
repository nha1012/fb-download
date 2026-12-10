import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../src/types.js';
import {
  detectPlatform,
  extractFacebookVideoId,
  extractInstagramShortcode,
  extractTikTokVideoId,
  isAllowedFacebookPageUrl,
  isAllowedInstagramPageUrl,
  isAllowedTikTokPageUrl,
  normalizeFacebookUrl,
  normalizeInstagramUrl,
  normalizeTikTokUrl,
  resolveMediaReferer,
  sanitizeFilename,
  toDesktopReelUrl,
  validateFacebookMediaUrl,
  validateMediaUrl,
} from '../src/utils/url.js';

test('detectPlatform identifies Facebook, TikTok, and Instagram URLs accurately', () => {
  const fb = detectPlatform('fb.watch/abc123XYZ/');
  assert.equal(fb.platform, 'facebook');
  assert.equal(fb.url.toString(), 'https://fb.watch/abc123XYZ/');

  const tt = detectPlatform('http://vm.tiktok.com/ZM12345/');
  assert.equal(tt.platform, 'tiktok');
  assert.equal(tt.url.toString(), 'https://vm.tiktok.com/ZM12345/');

  const ig = detectPlatform('instagram.com/reel/C8vG_p1y7V6/');
  assert.equal(ig.platform, 'instagram');
  assert.equal(ig.url.toString(), 'https://instagram.com/reel/C8vG_p1y7V6/');

  assert.throws(() => detectPlatform('https://youtube.com/shorts/123'), AppError);
});

test('normalizeFacebookUrl accepts valid facebook & fb.watch URLs and enforces https', () => {
  const u1 = normalizeFacebookUrl('http://www.facebook.com/reel/1234567890');
  assert.equal(u1.toString(), 'https://www.facebook.com/reel/1234567890');

  const u2 = normalizeFacebookUrl('fb.watch/abc123XYZ/');
  assert.equal(u2.toString(), 'https://fb.watch/abc123XYZ/');
});

test('normalizeFacebookUrl rejects empty, invalid, and non-Facebook domains', () => {
  assert.throws(() => normalizeFacebookUrl('   '), AppError);
  assert.throws(() => normalizeFacebookUrl('https://youtube.com/shorts/123'), AppError);
  assert.throws(() => normalizeFacebookUrl('https://evil-facebook.com/reel/123'), AppError);
  assert.throws(() => normalizeFacebookUrl('javascript:alert(1)'), AppError);
});

test('normalizeTikTokUrl accepts valid TikTok domains and rejects others', () => {
  const u = normalizeTikTokUrl('https://www.tiktok.com/@scout2015/video/6718335390845095173');
  assert.equal(u.hostname, 'www.tiktok.com');
  assert.throws(() => normalizeTikTokUrl('https://evil-tiktok.com/video/1'), AppError);
});

test('isAllowedFacebookPageUrl and isAllowedTikTokPageUrl block SSRF redirect targets', () => {
  assert.equal(isAllowedFacebookPageUrl('https://www.facebook.com/reel/999'), true);
  assert.equal(isAllowedFacebookPageUrl('https://m.facebook.com/watch/?v=999'), true);
  assert.equal(isAllowedFacebookPageUrl('https://fb.watch/xyz/'), true);
  assert.equal(isAllowedFacebookPageUrl('http://127.0.0.1:8080/admin'), false);
  assert.equal(isAllowedFacebookPageUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedFacebookPageUrl('https://attacker.example/facebook.com'), false);

  assert.equal(isAllowedTikTokPageUrl('https://vt.tiktok.com/ZS123/'), true);
  assert.equal(isAllowedTikTokPageUrl('http://127.0.0.1/tiktok'), false);
});

test('validateFacebookMediaUrl and validateMediaUrl allow only trusted CDN hosts', () => {
  const validFb = validateFacebookMediaUrl(
    'https://video.fsgn5-10.fna.fbcdn.net/v/t42.1790-2/123.mp4'
  );
  assert.equal(validFb.hostname, 'video.fsgn5-10.fna.fbcdn.net');

  const validTt = validateMediaUrl('https://v16-notes.tiktokcdn-us.com/abc/video.mp4');
  assert.equal(validTt.hostname, 'v16-notes.tiktokcdn-us.com');

  assert.throws(() => validateFacebookMediaUrl('http://localhost:3000/secret'), AppError);
  assert.throws(() => validateMediaUrl('https://example.com/video.mp4'), AppError);
});

test('extractFacebookVideoId and extractTikTokVideoId parse standard URLs', () => {
  assert.equal(
    extractFacebookVideoId(new URL('https://www.facebook.com/reel/1029384756')),
    '1029384756'
  );
  assert.equal(
    extractFacebookVideoId(new URL('https://www.facebook.com/watch/?v=555666777')),
    '555666777'
  );
  assert.equal(
    extractFacebookVideoId(new URL('https://www.facebook.com/somepage/videos/888999000/')),
    '888999000'
  );
  assert.equal(
    extractTikTokVideoId(new URL('https://www.tiktok.com/@scout2015/video/6718335390845095173')),
    '6718335390845095173'
  );
});

test('toDesktopReelUrl normalizes mobile hosts and strips tracking params', () => {
  const res = toDesktopReelUrl(
    new URL('https://m.facebook.com/watch/?v=12345&fbclid=IwAR0xyz&mibextid=abc')
  );
  assert.equal(res.hostname, 'www.facebook.com');
  assert.equal(res.search, '?v=12345');
});

test('sanitizeFilename strips unsafe characters', () => {
  assert.equal(sanitizeFilename('../../etc/passwd:reel?*'), '.. .. etc passwd reel');
  assert.equal(sanitizeFilename('   ', 'default-reel'), 'default-reel');
});

test('Instagram URL helpers validate domains, CDN hosts, shortcodes, and referer', () => {
  const igUrl = normalizeInstagramUrl('http://www.instagram.com/user/reel/AbC123_-xy/');
  assert.equal(igUrl.protocol, 'https:');
  assert.equal(extractInstagramShortcode(igUrl), 'AbC123_-xy');
  assert.equal(isAllowedInstagramPageUrl('https://instagr.am/p/XYZ123/'), true);
  assert.equal(isAllowedInstagramPageUrl('https://evil-instagram.com/p/XYZ/'), false);

  const cdn = validateMediaUrl('https://scontent-sin6-1.cdninstagram.com/v/t51.123/img.jpg');
  assert.equal(resolveMediaReferer(cdn.hostname), 'https://www.instagram.com/');
  assert.equal(resolveMediaReferer('v16.tiktokcdn.com'), 'https://www.tiktok.com/');
  assert.equal(resolveMediaReferer('video.fdad3-6.fna.fbcdn.net'), 'https://www.facebook.com/');
});
