import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { MediaInfo, Platform, QualityLabel, VideoQuality } from '../types.js';
import {
  extractFacebookVideoId,
  extractInstagramShortcode,
  extractTikTokVideoId,
  validateMediaUrl,
} from '../utils/url.js';

const execFileAsync = promisify(execFile);

interface YtDlpFormat {
  format_id?: string;
  url?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  height?: number;
  width?: number;
  tbr?: number;
}

interface YtDlpOutput {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  thumbnail?: string;
  duration?: number;
  webpage_url?: string;
  url?: string;
  formats?: YtDlpFormat[];
}

function getYtDlpBinary(): string {
  return process.env.YT_DLP_PATH?.trim() || 'yt-dlp';
}

/** Checks whether `yt-dlp` is installed and executable on the host. */
export async function isYtDlpAvailable(): Promise<boolean> {
  try {
    await execFileAsync(getYtDlpBinary(), ['--version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

function toSafeMediaUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    return validateMediaUrl(raw).toString();
  } catch {
    return undefined;
  }
}

/** Extracts Facebook or TikTok video streams using `yt-dlp --dump-single-json` when installed. */
export async function extractWithYtDlp(
  normalizedUrl: URL,
  platform: Platform = 'facebook'
): Promise<MediaInfo | null> {
  const available = await isYtDlpAvailable();
  if (!available) return null;

  const { stdout } = await execFileAsync(
    getYtDlpBinary(),
    ['--dump-single-json', '--no-warnings', '--no-playlist', normalizedUrl.toString()],
    {
      timeout: 25_000,
      maxBuffer: 10 * 1024 * 1024,
    }
  );

  const info = JSON.parse(stdout) as YtDlpOutput;
  const formats = Array.isArray(info.formats) ? info.formats : [];

  const progressiveMp4 = formats
    .filter(
      (f) =>
        f.url &&
        f.ext === 'mp4' &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        f.acodec &&
        f.acodec !== 'none'
    )
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));

  const qualities: VideoQuality[] = [];
  const seenUrls = new Set<string>();

  for (const fmt of progressiveMp4) {
    const safeUrl = toSafeMediaUrl(fmt.url);
    if (!safeUrl || seenUrls.has(safeUrl)) continue;
    seenUrls.add(safeUrl);

    const isHd = (fmt.height ?? 0) >= 720 || qualities.length === 0;
    const label: QualityLabel = isHd && !qualities.some((q) => q.label === 'HD') ? 'HD' : 'SD';

    qualities.push({
      label,
      resolution:
        fmt.width && fmt.height
          ? `${fmt.width}x${fmt.height}`
          : fmt.height
            ? `${fmt.height}p`
            : undefined,
      url: safeUrl,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  if (qualities.length === 0 && info.url) {
    const safeUrl = toSafeMediaUrl(info.url);
    if (safeUrl) {
      qualities.push({
        label: 'Original',
        url: safeUrl,
        mimeType: 'video/mp4',
        ext: 'mp4',
        hasAudio: true,
      });
    }
  }

  if (qualities.length === 0) {
    return null;
  }

  const fallbackId =
    platform === 'tiktok'
      ? extractTikTokVideoId(normalizedUrl)
      : platform === 'instagram'
        ? extractInstagramShortcode(normalizedUrl)
        : extractFacebookVideoId(normalizedUrl);
  const videoId = info.id || fallbackId;
  const defaultTitle =
    platform === 'tiktok'
      ? 'TikTok Video'
      : platform === 'instagram'
        ? 'Instagram Reel'
        : 'Facebook Reel';

  return {
    id: videoId,
    platform,
    sourceUrl: normalizedUrl.toString(),
    resolvedUrl: info.webpage_url || normalizedUrl.toString(),
    title: info.title?.trim() || (videoId ? `${defaultTitle} ${videoId}` : defaultTitle),
    author: info.uploader || info.channel || undefined,
    thumbnail: toSafeMediaUrl(info.thumbnail),
    durationSeconds: typeof info.duration === 'number' ? Math.round(info.duration) : undefined,
    qualities,
    extractorUsed: 'yt-dlp',
  };
}
