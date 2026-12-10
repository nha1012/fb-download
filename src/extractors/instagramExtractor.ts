import { AppError, type ExtractOptions, type MediaInfo } from '../types.js';
import { extractInstagramShortcode, isAllowedInstagramPageUrl } from '../utils/url.js';
import {
  parseInstagramEmbedHtml,
  parseInstagramGraphqlPayload,
  parseInstagramMetaHtml,
} from './instagramParser.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CRAWLER_UA = 'Googlebot/2.1 (+http://www.google.com/bot.html)';
const WHATSAPP_UA = 'WhatsApp/2.23.20.0';

const GRAPHQL_DOC_IDS = ['8845758582119845', '10015901848480474'];

async function resolveInstagramUrl(initialUrl: string, timeoutMs = 8_000): Promise<string> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 5; hop += 1) {
    if (!isAllowedInstagramPageUrl(currentUrl)) {
      throw new AppError('Redirect Instagram tới domain không hợp lệ.', 400, 'INVALID_REDIRECT');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      return currentUrl;
    } catch {
      return currentUrl;
    } finally {
      clearTimeout(timer);
    }
  }

  return currentUrl;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tryGraphqlExtract(
  shortcode: string,
  sourceUrl: string,
  resolvedUrl: string,
  userCookie?: string
): Promise<MediaInfo | null> {
  try {
    const pageRes = await fetchWithTimeout(resolvedUrl, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html',
        ...(userCookie ? { Cookie: userCookie } : {}),
      },
    });
    const setCookies = pageRes.headers.getSetCookie?.() || [];
    const html = await pageRes.text();

    // If full page already contains inline xdt_shortcode_media JSON (e.g. valid session cookie)
    if (html.includes('xdt_shortcode_media')) {
      const parsedInline = parseInstagramMetaHtml(html, sourceUrl, resolvedUrl);
      if (parsedInline && (parsedInline.qualities.length > 0 || (parsedInline.images?.length ?? 0) > 0)) {
        return parsedInline;
      }
    }

    const lsd = html.match(/"LSD",\[\],\{"token":"([^"]+)"\}/)?.[1] || 'AVqbxe3J_YA';
    const cookieParts = setCookies.map((c) => c.split(';')[0]).filter(Boolean);
    const combinedCookie = [userCookie, ...cookieParts].filter(Boolean).join('; ');
    const csrfMatch = combinedCookie.match(/(?:^|;\s*)csrftoken=([^;]+)/i);
    const csrfToken = csrfMatch?.[1] || '';

    for (const docId of GRAPHQL_DOC_IDS) {
      const res = await fetchWithTimeout('https://www.instagram.com/api/graphql', {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-IG-App-ID': '936619743392459',
          'X-FB-LSD': lsd,
          'X-CSRFToken': csrfToken,
          'X-FB-Friendly-Name': 'PolarisPostActionLoadPostQueryQuery',
          ...(combinedCookie ? { Cookie: combinedCookie } : {}),
          Referer: resolvedUrl,
          Origin: 'https://www.instagram.com',
        },
        body: new URLSearchParams({
          av: '0',
          __d: 'www',
          __user: '0',
          __a: '1',
          lsd,
          fb_api_caller_class: 'RelayModern',
          fb_api_req_friendly_name: 'PolarisPostActionLoadPostQueryQuery',
          variables: JSON.stringify({
            shortcode,
            fetch_tagged_user_count: null,
            hoisted_comment_id: null,
            hoisted_reply_id: null,
          }),
          server_timestamps: 'true',
          doc_id: docId,
        }),
      });

      if (!res.ok) continue;
      const text = await res.text();
      if (!text.startsWith('{')) continue;

      const parsed = parseInstagramGraphqlPayload(JSON.parse(text), sourceUrl, resolvedUrl);
      if (parsed) return parsed;
    }
  } catch {
    // Fall through cleanly
  }

  return null;
}

export interface InstagramDirectResult {
  media: MediaInfo | null;
  unavailableHint: boolean;
  requiresLoginHint: boolean;
}

/**
 * Extracts public Instagram Reels, Videos, Photos, and Carousels without external dependencies.
 * Uses user Cookie + GraphQL when provided, `/embed/captioned/`, and crawler meta tags.
 */
export async function extractInstagram(
  normalizedUrl: URL,
  options: ExtractOptions = {}
): Promise<InstagramDirectResult> {
  const sourceUrl = normalizedUrl.toString();
  const isShortHost = /^instagr\.am$/i.test(normalizedUrl.hostname);
  const resolvedUrl = isShortHost ? await resolveInstagramUrl(sourceUrl) : sourceUrl;
  const shortcode = extractInstagramShortcode(new URL(resolvedUrl));

  if (!shortcode) {
    throw new AppError(
      'Link Instagram cần trỏ tới bài viết hoặc Reel cụ thể (ví dụ instagram.com/reel/... hoặc instagram.com/p/...).',
      400,
      'INVALID_INSTAGRAM_URL'
    );
  }

  const cookie = options.cookie?.trim();
  const isExplicitReel = /\/(?:reel|reels|tv)\//i.test(resolvedUrl);

  // 1) If user supplied an Instagram cookie, try GraphQL first (unlocks Reels & Carousels reliably)
  if (cookie) {
    const gqlMedia = await tryGraphqlExtract(shortcode, sourceUrl, resolvedUrl, cookie);
    if (gqlMedia) {
      return { media: gqlMedia, unavailableHint: false, requiresLoginHint: false };
    }
  }

  // 2) Try Instagram /embed/captioned/ endpoint (works without login for public photos & some embeds)
  let unavailableHint = false;
  try {
    const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
    const embedRes = await fetchWithTimeout(embedUrl, {
      method: 'GET',
      headers: {
        'User-Agent': CRAWLER_UA,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (embedRes.ok) {
      const embedHtml = await embedRes.text();
      const parsedEmbed = parseInstagramEmbedHtml(embedHtml, sourceUrl, resolvedUrl);
      unavailableHint = parsedEmbed.unavailableHint;
      if (parsedEmbed.media) {
        if (!isExplicitReel || parsedEmbed.media.qualities.length > 0) {
          return { media: parsedEmbed.media, unavailableHint: false, requiresLoginHint: false };
        }
      }
    }
  } catch {
    // Fall through
  }

  // 3) Try anonymous GraphQL (succeeds on non-rate-limited residential/clean IPs)
  if (!cookie) {
    const anonGql = await tryGraphqlExtract(shortcode, sourceUrl, resolvedUrl);
    if (anonGql) {
      return { media: anonGql, unavailableHint: false, requiresLoginHint: false };
    }
  }

  // 4) Try crawler og:video / og:image meta tags on the canonical post/reel page
  try {
    const metaRes = await fetchWithTimeout(resolvedUrl, {
      method: 'GET',
      headers: {
        'User-Agent': WHATSAPP_UA,
        Accept: 'text/html',
      },
    });
    if (metaRes.ok) {
      const metaHtml = await metaRes.text();
      const metaMedia = parseInstagramMetaHtml(metaHtml, sourceUrl, resolvedUrl);
      if (metaMedia && (!isExplicitReel || metaMedia.qualities.length > 0)) {
        return { media: metaMedia, unavailableHint: false, requiresLoginHint: false };
      }
    }
  } catch {
    // Fall through
  }

  return {
    media: null,
    unavailableHint,
    requiresLoginHint: !unavailableHint,
  };
}
