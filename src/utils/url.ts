import { AppError, type Platform } from '../types.js';

const FACEBOOK_PAGE_SUFFIXES = ['facebook.com', 'fb.watch', 'fb.com'];
const TIKTOK_PAGE_SUFFIXES = ['tiktok.com', 'tiktokv.com'];
const INSTAGRAM_PAGE_SUFFIXES = ['instagram.com', 'instagr.am'];

const FACEBOOK_MEDIA_SUFFIXES = ['fbcdn.net', 'fbsbx.com', 'facebook.com'];
const TIKTOK_MEDIA_SUFFIXES = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-in.com',
  'tiktokcdn-eu.com',
  'tiktokrow-cdn.com',
  'tiktokv.com',
  'tiktokv.eu',
  'tiktokv.us',
  'tiktokstaticb.com',
  'tiktok.com',
  'muscdn.com',
  'byteoversea.com',
  'byteicdn.com',
  'ibytedtos.com',
  'tikwm.com',
];
const INSTAGRAM_MEDIA_SUFFIXES = ['cdninstagram.com', 'fbcdn.net', 'instagram.com'];

/** Checks if a hostname matches a domain or is a subdomain of it. */
function matchesDomainSuffix(hostname: string, suffixes: string[]): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  return suffixes.some((suffix) => lower === suffix || lower.endsWith(`.${suffix}`));
}

/** Parses raw URL input and enforces HTTP/HTTPS protocol. */
function parseHttpUrl(rawInput: string): URL {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new AppError('Vui lòng nhập link Facebook, TikTok hoặc Instagram.', 400, 'EMPTY_URL');
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new AppError('Link không hợp lệ. Vui lòng kiểm tra lại URL.', 400, 'INVALID_URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Chỉ hỗ trợ giao thức HTTP/HTTPS.', 400, 'INVALID_PROTOCOL');
  }

  parsed.protocol = 'https:';
  return parsed;
}

/** Detects whether a user-supplied URL belongs to Facebook, TikTok, or Instagram and normalizes it. */
export function detectPlatform(rawInput: string): { platform: Platform; url: URL } {
  const parsed = parseHttpUrl(rawInput);

  if (matchesDomainSuffix(parsed.hostname, FACEBOOK_PAGE_SUFFIXES)) {
    return { platform: 'facebook', url: parsed };
  }

  if (matchesDomainSuffix(parsed.hostname, TIKTOK_PAGE_SUFFIXES)) {
    return { platform: 'tiktok', url: parsed };
  }

  if (matchesDomainSuffix(parsed.hostname, INSTAGRAM_PAGE_SUFFIXES)) {
    return { platform: 'instagram', url: parsed };
  }

  throw new AppError(
    'Link không thuộc Facebook (facebook.com, fb.watch), TikTok (tiktok.com, vm.tiktok.com) hoặc Instagram (instagram.com).',
    400,
    'UNSUPPORTED_DOMAIN'
  );
}

/** Validates and normalizes a user-supplied Facebook Reel/Video URL. */
export function normalizeFacebookUrl(rawInput: string): URL {
  const parsed = parseHttpUrl(rawInput);
  if (!matchesDomainSuffix(parsed.hostname, FACEBOOK_PAGE_SUFFIXES)) {
    throw new AppError(
      'Link không thuộc Facebook (facebook.com hoặc fb.watch).',
      400,
      'UNSUPPORTED_DOMAIN'
    );
  }
  return parsed;
}

/** Validates and normalizes a user-supplied TikTok Video URL. */
export function normalizeTikTokUrl(rawInput: string): URL {
  const parsed = parseHttpUrl(rawInput);
  if (!matchesDomainSuffix(parsed.hostname, TIKTOK_PAGE_SUFFIXES)) {
    throw new AppError(
      'Link không thuộc TikTok (tiktok.com, vm.tiktok.com hoặc vt.tiktok.com).',
      400,
      'UNSUPPORTED_DOMAIN'
    );
  }
  return parsed;
}

/** Validates and normalizes a user-supplied Instagram URL. */
export function normalizeInstagramUrl(rawInput: string): URL {
  const parsed = parseHttpUrl(rawInput);
  if (!matchesDomainSuffix(parsed.hostname, INSTAGRAM_PAGE_SUFFIXES)) {
    throw new AppError(
      'Link không thuộc Instagram (instagram.com hoặc instagr.am).',
      400,
      'UNSUPPORTED_DOMAIN'
    );
  }
  return parsed;
}

/** Checks whether a redirect target stays on allowed Facebook domains. */
export function isAllowedFacebookPageUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      matchesDomainSuffix(parsed.hostname, FACEBOOK_PAGE_SUFFIXES)
    );
  } catch {
    return false;
  }
}

/** Checks whether a redirect target stays on allowed TikTok domains. */
export function isAllowedTikTokPageUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      matchesDomainSuffix(parsed.hostname, TIKTOK_PAGE_SUFFIXES)
    );
  } catch {
    return false;
  }
}

/** Checks whether a redirect target stays on allowed Instagram domains. */
export function isAllowedInstagramPageUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      matchesDomainSuffix(parsed.hostname, INSTAGRAM_PAGE_SUFFIXES)
    );
  } catch {
    return false;
  }
}

/** Validates a media URL against a list of allowed CDN domain suffixes. */
function validateMediaUrlWithSuffixes(rawUrl: string, suffixes: string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError('URL media không hợp lệ.', 400, 'INVALID_MEDIA_URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Protocol media không hợp lệ.', 400, 'INVALID_MEDIA_PROTOCOL');
  }

  if (!matchesDomainSuffix(parsed.hostname, suffixes)) {
    throw new AppError(
      'URL media không thuộc CDN hợp lệ được phép.',
      403,
      'FORBIDDEN_MEDIA_HOST'
    );
  }

  return parsed;
}

/** Validates that a media/thumbnail URL belongs to a Facebook CDN host (SSRF guard). */
export function validateFacebookMediaUrl(rawUrl: string): URL {
  return validateMediaUrlWithSuffixes(rawUrl, FACEBOOK_MEDIA_SUFFIXES);
}

/** Validates that a media/thumbnail URL belongs to an allowed Facebook, TikTok, or Instagram CDN host. */
export function validateMediaUrl(rawUrl: string): URL {
  return validateMediaUrlWithSuffixes(rawUrl, [
    ...FACEBOOK_MEDIA_SUFFIXES,
    ...TIKTOK_MEDIA_SUFFIXES,
    ...INSTAGRAM_MEDIA_SUFFIXES,
  ]);
}

/** Returns true if the URL belongs to a TikTok CDN domain (used to select Referer header). */
export function isTikTokMediaHost(hostname: string): boolean {
  return matchesDomainSuffix(hostname, TIKTOK_MEDIA_SUFFIXES);
}

/** Returns true if the URL belongs to an Instagram CDN domain. */
export function isInstagramMediaHost(hostname: string): boolean {
  return matchesDomainSuffix(hostname, ['cdninstagram.com', 'instagram.com']);
}

/** Resolves the appropriate Referer header for an upstream CDN hostname. */
export function resolveMediaReferer(hostname: string): string {
  if (isTikTokMediaHost(hostname)) return 'https://www.tiktok.com/';
  if (isInstagramMediaHost(hostname)) return 'https://www.instagram.com/';
  return 'https://www.facebook.com/';
}

/** Extracts a numeric Reel/Video ID from standard Facebook URL patterns if present. */
export function extractFacebookVideoId(url: URL): string | undefined {
  const path = url.pathname;
  const patterns = [
    /\/reel\/(\d+)/i,
    /\/reels\/(\d+)/i,
    /\/videos\/(?:[^/]+\/)?(\d+)/i,
    /\/watch\/?\?.*v=(\d+)/i,
  ];

  for (const pattern of patterns) {
    const match = (path + url.search).match(pattern);
    if (match?.[1]) return match[1];
  }

  const vParam = url.searchParams.get('v');
  if (vParam && /^\d+$/.test(vParam)) return vParam;

  return undefined;
}

/** Extracts a numeric TikTok video ID from standard TikTok URL patterns if present. */
export function extractTikTokVideoId(url: URL): string | undefined {
  const match = url.pathname.match(/\/(?:video|photo|v)\/(\d+)/i);
  return match?.[1];
}

/** Extracts an Instagram post/reel shortcode from `/p/`, `/reel/`, `/reels/`, or `/tv/` URLs. */
export function extractInstagramShortcode(url: URL): string | undefined {
  const match = url.pathname.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  return match?.[1];
}

/** Builds a clean desktop Facebook Reel URL when an ID is known. */
export function toDesktopReelUrl(url: URL): URL {
  const normalized = new URL(url.toString());
  const host = normalized.hostname.toLowerCase();

  if (
    host === 'm.facebook.com' ||
    host === 'mbasic.facebook.com' ||
    host === 'touch.facebook.com' ||
    host === 'facebook.com'
  ) {
    normalized.hostname = 'www.facebook.com';
  }

  const keepParams = new Set(['v', 'id', 'story_fbid']);
  for (const key of [...normalized.searchParams.keys()]) {
    if (!keepParams.has(key)) {
      normalized.searchParams.delete(key);
    }
  }

  return normalized;
}

/** Produces a safe ASCII/UTF-8 friendly filename base without path traversal characters. */
export function sanitizeFilename(name: string, fallback = 'downloaded-video'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*#\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}
