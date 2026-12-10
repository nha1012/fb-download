import { AppError, type ExtractOptions, type MediaInfo } from '../types.js';
import { TtlCache } from '../utils/cache.js';
import { detectPlatform } from '../utils/url.js';
import { extractWithDirectScraper } from './directExtractor.js';
import { extractInstagram } from './instagramExtractor.js';
import { extractTikTok } from './tiktokExtractor.js';
import { extractWithYtDlp, isYtDlpAvailable } from './ytDlpExtractor.js';

const extractCache = new TtlCache<MediaInfo>(300, 5 * 60 * 1000);

/**
 * Extracts downloadable Facebook, TikTok, or Instagram media metadata & stream URLs.
 * Automatically detects the platform, caches public extractions, and falls back to `yt-dlp`.
 */
export async function extractMedia(
  rawUrl: string,
  options: ExtractOptions = {}
): Promise<MediaInfo> {
  const { platform, url: normalizedUrl } = detectPlatform(rawUrl);
  const canUseCache = !options.cookie?.trim() && !options.preferYtDlp;
  const cacheKey = `${platform}:${normalizedUrl.toString()}`;

  if (canUseCache) {
    const cached = extractCache.get(cacheKey);
    if (cached) return cached;
  }

  const result = await performExtraction(platform, normalizedUrl, options);

  if (canUseCache) {
    extractCache.set(cacheKey, result);
  }

  return result;
}

async function performExtraction(
  platform: 'facebook' | 'tiktok' | 'instagram',
  normalizedUrl: URL,
  options: ExtractOptions
): Promise<MediaInfo> {
  if (options.preferYtDlp) {
    const ytResult = await extractWithYtDlp(normalizedUrl, platform).catch(() => null);
    if (ytResult) return ytResult;
  }

  if (platform === 'instagram') {
    const igResult = await extractInstagram(normalizedUrl, options);
    if (igResult.media) {
      return igResult.media;
    }

    const ytAvailable = await isYtDlpAvailable();
    if (ytAvailable) {
      try {
        const ytResult = await extractWithYtDlp(normalizedUrl, 'instagram');
        if (ytResult) return ytResult;
      } catch {
        // Fall through to informative error
      }
    }

    if (igResult.unavailableHint) {
      throw new AppError(
        'Bài viết hoặc Reel Instagram không tồn tại, đã bị xóa hoặc ở chế độ riêng tư.',
        404,
        'VIDEO_UNAVAILABLE'
      );
    }

    throw new AppError(
      'Instagram đang yêu cầu đăng nhập để lấy luồng video trực tiếp cho link này. Thử dán Cookie Instagram trong Tùy chọn nâng cao hoặc thử bài viết/ảnh công khai khác.',
      422,
      'LOGIN_REQUIRED'
    );
  }

  if (platform === 'tiktok') {
    const tikTokResult = await extractTikTok(normalizedUrl);
    if (tikTokResult) {
      return tikTokResult;
    }

    const ytAvailable = await isYtDlpAvailable();
    if (ytAvailable) {
      try {
        const ytResult = await extractWithYtDlp(normalizedUrl, 'tiktok');
        if (ytResult) return ytResult;
      } catch {
        // Fall through to informative error
      }
    }

    throw new AppError(
      'Không trích xuất được video TikTok từ link này. Video có thể ở chế độ riêng tư, bị xóa hoặc link không hợp lệ.',
      422,
      'TIKTOK_EXTRACTION_FAILED'
    );
  }

  const directResult = await extractWithDirectScraper(normalizedUrl, options);
  if (directResult.reel) {
    return directResult.reel;
  }

  const ytAvailable = await isYtDlpAvailable();
  if (ytAvailable) {
    try {
      const ytResult = await extractWithYtDlp(normalizedUrl, 'facebook');
      if (ytResult) return ytResult;
    } catch {
      // Fall through to informative error message below
    }
  }

  if (directResult.unavailableHint) {
    throw new AppError(
      'Video không tồn tại, đã bị xóa hoặc không ở chế độ công khai.',
      404,
      'VIDEO_UNAVAILABLE'
    );
  }

  if (directResult.requiresLoginHint) {
    throw new AppError(
      ytAvailable
        ? 'Facebook yêu cầu đăng nhập để xem Reel này (có thể là video riêng tư).'
        : 'Facebook yêu cầu đăng nhập hoặc chặn truy cập trực tiếp cho link này. Thử link công khai khác hoặc dùng Cookie Facebook trong Tùy chọn nâng cao.',
      422,
      'LOGIN_REQUIRED'
    );
  }

  throw new AppError(
    ytAvailable
      ? 'Không trích xuất được link video từ URL này. Hãy kiểm tra lại link công khai.'
      : 'Không tìm thấy luồng video trực tiếp trong trang Facebook (link có thể là riêng tư hoặc dùng định dạng mã hóa).',
    422,
    'EXTRACTION_FAILED'
  );
}

/** Backwards-compatible alias for `extractMedia`. */
export const extractReel = extractMedia;
