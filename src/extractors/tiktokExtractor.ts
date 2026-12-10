import { AppError, type MediaInfo } from '../types.js';
import { isAllowedTikTokPageUrl } from '../utils/url.js';
import { parseTikTokHtml, parseTikWmResponse, type TikWmPayload } from './tiktokParser.js';

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TIKWM_MIN_INTERVAL_MS = 1150;
let tikWmQueue: Promise<void> = Promise.resolve();
let lastTikWmRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Ensures outbound TikWM API requests obey its 1 request/second rate limit. */
async function runPacedTikWmRequest<T>(task: () => Promise<T>): Promise<T> {
  const prev = tikWmQueue;
  let release!: () => void;
  tikWmQueue = new Promise<void>((resolve) => {
    release = resolve;
  });

  await prev;
  try {
    const elapsed = Date.now() - lastTikWmRequestAt;
    if (elapsed < TIKWM_MIN_INTERVAL_MS) {
      await sleep(TIKWM_MIN_INTERVAL_MS - elapsed);
    }
    lastTikWmRequestAt = Date.now();
    return await task();
  } finally {
    release();
  }
}

async function fetchTikWmPayload(resolvedUrl: string): Promise<TikWmPayload | null> {
  const apiUrl = new URL('https://www.tikwm.com/api/');
  apiUrl.searchParams.set('url', resolvedUrl);
  apiUrl.searchParams.set('hd', '1');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const outcome = await runPacedTikWmRequest(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(apiUrl.toString(), {
          method: 'GET',
          headers: {
            'User-Agent': BROWSER_USER_AGENT,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (res.status === 429) {
          return { retry: true as const, payload: null };
        }
        if (!res.ok) {
          return { retry: false as const, payload: null };
        }
        const payload = (await res.json()) as TikWmPayload;
        const isRateLimited =
          payload?.code !== 0 &&
          typeof payload?.msg === 'string' &&
          /(limit|request|frequent|busy)/i.test(payload.msg);
        return { retry: isRateLimited, payload };
      } finally {
        clearTimeout(timer);
      }
    });

    if (outcome.payload?.code === 0 && outcome.payload.data) {
      return outcome.payload;
    }
    if (!outcome.retry) {
      return outcome.payload;
    }
  }

  return null;
}

/** Resolves short TikTok links (`vm.tiktok.com`, `vt.tiktok.com`, `/t/`) across TikTok domains only. */
async function resolveTikTokUrl(initialUrl: string, timeoutMs = 8_000): Promise<string> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 6; hop += 1) {
    if (!isAllowedTikTokPageUrl(currentUrl)) {
      throw new AppError('Redirect TikTok tới domain không hợp lệ.', 400, 'INVALID_REDIRECT');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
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

/** Extracts TikTok video via TikWM public API first, with direct HTML hydration fallback. */
export async function extractTikTok(normalizedUrl: URL): Promise<MediaInfo | null> {
  const sourceUrl = normalizedUrl.toString();
  const isShortHost =
    /^(vm|vt)\.tiktok\.com$/i.test(normalizedUrl.hostname) ||
    normalizedUrl.pathname.startsWith('/t/');
  const resolvedUrl = isShortHost ? await resolveTikTokUrl(sourceUrl) : sourceUrl;

  // Strategy 1: TikWM public API (paced & retried on 1 req/s rate limit)
  try {
    const payload = await fetchTikWmPayload(resolvedUrl);
    if (payload) {
      const parsed = parseTikWmResponse(payload, sourceUrl, resolvedUrl);
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // Fall through to direct HTML scraping
  }

  // Strategy 2: Direct TikTok HTML hydration fallback
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(resolvedUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      });
      if (res.ok) {
        const html = await res.text();
        const parsedHtml = parseTikTokHtml(html, sourceUrl, resolvedUrl);
        if (parsedHtml) {
          return parsedHtml;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Let orchestrator try yt-dlp fallback or surface clean error
  }

  return null;
}
