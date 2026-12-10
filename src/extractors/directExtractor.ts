import { AppError, type ExtractOptions, type ReelInfo } from '../types.js';
import {
  extractFacebookVideoId,
  isAllowedFacebookPageUrl,
  toDesktopReelUrl,
} from '../utils/url.js';
import { parseFacebookHtml, type ParsedFacebookHtml } from './htmlParser.js';

const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

interface FetchHtmlResult {
  finalUrl: string;
  status: number;
  html: string;
}

/** Fetches a Facebook page while enforcing domain checks across every redirect hop. */
async function fetchFacebookHtml(
  initialUrl: string,
  userAgent: string,
  cookie?: string,
  timeoutMs = 12_000
): Promise<FetchHtmlResult> {
  let currentUrl = initialUrl;
  const maxRedirects = 6;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isAllowedFacebookPageUrl(currentUrl)) {
      throw new AppError('Redirect chuyển hướng tới domain không hợp lệ.', 400, 'INVALID_REDIRECT');
    }

    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
      'Cache-Control': 'no-cache',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
    };

    if (cookie?.trim()) {
      headers.Cookie = cookie.trim();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new AppError('Facebook trả về redirect không hợp lệ.', 502, 'BAD_REDIRECT');
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      const html = await response.text();
      return {
        finalUrl: currentUrl,
        status: response.status,
        html,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError('Quá nhiều lượt chuyển hướng từ Facebook.', 502, 'TOO_MANY_REDIRECTS');
}

function mergeParsedMetadata(primary: ParsedFacebookHtml, secondary: ParsedFacebookHtml): ParsedFacebookHtml {
  return {
    title: primary.title || secondary.title,
    author: primary.author || secondary.author,
    thumbnail: primary.thumbnail || secondary.thumbnail,
    durationSeconds: primary.durationSeconds ?? secondary.durationSeconds,
    qualities: primary.qualities.length > 0 ? primary.qualities : secondary.qualities,
    requiresLoginHint: primary.requiresLoginHint || secondary.requiresLoginHint,
    unavailableHint: primary.unavailableHint || secondary.unavailableHint,
  };
}

/** Attempts direct HTTP/HTML extraction without external binaries. */
export async function extractWithDirectScraper(
  normalizedUrl: URL,
  options: ExtractOptions = {}
): Promise<{ reel: ReelInfo | null; requiresLoginHint: boolean; unavailableHint: boolean }> {
  const desktopTarget = toDesktopReelUrl(normalizedUrl);
  let resolvedUrl = desktopTarget.toString();
  let combined: ParsedFacebookHtml = {
    qualities: [],
    requiresLoginHint: false,
    unavailableHint: false,
  };

  // Strategy 1: Desktop page fetch (handles /reel/, /share/r/, fb.watch redirects too)
  try {
    const desktopRes = await fetchFacebookHtml(
      desktopTarget.toString(),
      DESKTOP_USER_AGENT,
      options.cookie
    );
    resolvedUrl = desktopRes.finalUrl;
    const parsedDesktop = parseFacebookHtml(desktopRes.html);
    combined = mergeParsedMetadata(combined, parsedDesktop);
  } catch (err) {
    if (err instanceof AppError) throw err;
  }

  // Strategy 2: Video embed endpoint if no streams were found yet
  if (combined.qualities.length === 0) {
    const embedUrl = new URL('https://www.facebook.com/plugins/video.php');
    embedUrl.searchParams.set('href', resolvedUrl);
    embedUrl.searchParams.set('show_text', 'false');

    try {
      const embedRes = await fetchFacebookHtml(
        embedUrl.toString(),
        DESKTOP_USER_AGENT,
        options.cookie
      );
      const parsedEmbed = parseFacebookHtml(embedRes.html);
      combined = mergeParsedMetadata(combined, parsedEmbed);
    } catch {
      // Ignore secondary fallback errors and continue
    }
  }

  // Strategy 3: Mobile/mbasic endpoint fallback
  if (combined.qualities.length === 0) {
    try {
      const mobileUrl = new URL(resolvedUrl);
      mobileUrl.hostname = 'mbasic.facebook.com';
      const mobileRes = await fetchFacebookHtml(
        mobileUrl.toString(),
        MOBILE_USER_AGENT,
        options.cookie
      );
      const parsedMobile = parseFacebookHtml(mobileRes.html);
      combined = mergeParsedMetadata(combined, parsedMobile);
    } catch {
      // Ignore fallback error
    }
  }

  if (combined.qualities.length === 0) {
    return {
      reel: null,
      requiresLoginHint: combined.requiresLoginHint,
      unavailableHint: combined.unavailableHint,
    };
  }

  let videoId = extractFacebookVideoId(normalizedUrl);
  if (!videoId) {
    try {
      videoId = extractFacebookVideoId(new URL(resolvedUrl));
    } catch {
      videoId = undefined;
    }
  }

  return {
    reel: {
      id: videoId,
      platform: 'facebook',
      sourceUrl: normalizedUrl.toString(),
      resolvedUrl,
      title: combined.title || (videoId ? `Facebook Reel ${videoId}` : 'Facebook Reel'),
      author: combined.author,
      thumbnail: combined.thumbnail,
      durationSeconds: combined.durationSeconds,
      qualities: combined.qualities,
      extractorUsed: 'direct',
    },
    requiresLoginHint: combined.requiresLoginHint,
    unavailableHint: combined.unavailableHint,
  };
}
