import type { MediaImage, MediaInfo, QualityLabel, VideoQuality } from '../types.js';
import { extractTikTokVideoId, validateMediaUrl } from '../utils/url.js';

export interface TikWmData {
  id?: string;
  title?: string;
  cover?: string;
  origin_cover?: string;
  duration?: number;
  play?: string;
  hdplay?: string;
  wmplay?: string;
  music?: string;
  music_info?: {
    play?: string;
    title?: string;
  };
  images?: string[];
  size?: number;
  hd_size?: number;
  wm_size?: number;
  author?: {
    unique_id?: string;
    nickname?: string;
  };
}

export interface TikWmPayload {
  code?: number;
  msg?: string;
  data?: TikWmData;
}

function safeCdnUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const resolved = trimmed.startsWith('/') ? `https://www.tikwm.com${trimmed}` : trimmed;
  if (!resolved.startsWith('http')) return undefined;
  try {
    return validateMediaUrl(resolved).toString();
  } catch {
    return undefined;
  }
}

function pushUniqueQuality(
  list: VideoQuality[],
  seen: Set<string>,
  candidate: Omit<VideoQuality, 'url'> & { rawUrl?: string }
): void {
  const valid = safeCdnUrl(candidate.rawUrl);
  if (!valid || seen.has(valid)) return;
  seen.add(valid);
  list.push({
    label: candidate.label,
    resolution: candidate.resolution,
    note: candidate.note,
    sizeBytes: candidate.sizeBytes,
    url: valid,
    mimeType: candidate.mimeType,
    ext: candidate.ext,
    hasAudio: candidate.hasAudio,
  });
}

/** Parses TikWM API JSON response into normalized MediaInfo. */
export function parseTikWmResponse(
  payload: TikWmPayload,
  sourceUrl: string,
  resolvedUrl = sourceUrl
): MediaInfo | null {
  if (payload?.code !== 0 || !payload.data) {
    return null;
  }

  const d = payload.data;
  const qualities: VideoQuality[] = [];
  const seen = new Set<string>();
  const images: MediaImage[] = [];
  const seenImages = new Set<string>();

  if (Array.isArray(d.images)) {
    for (const rawImg of d.images) {
      const valid = safeCdnUrl(rawImg);
      if (valid && !seenImages.has(valid)) {
        seenImages.add(valid);
        images.push({ url: valid });
      }
    }
  }

  const isSlideshow = images.length > 0;

  if (!isSlideshow) {
    pushUniqueQuality(qualities, seen, {
      label: 'Full HD',
      note: 'Không logo (Full HD)',
      sizeBytes: typeof d.hd_size === 'number' ? d.hd_size : undefined,
      rawUrl: d.hdplay,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });

    pushUniqueQuality(qualities, seen, {
      label: qualities.length === 0 ? 'HD' : 'SD',
      note: 'Không logo',
      sizeBytes: typeof d.size === 'number' ? d.size : undefined,
      rawUrl: d.play,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });

    pushUniqueQuality(qualities, seen, {
      label: 'Watermark',
      note: 'Có logo TikTok',
      sizeBytes: typeof d.wm_size === 'number' ? d.wm_size : undefined,
      rawUrl: d.wmplay,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  pushUniqueQuality(qualities, seen, {
    label: 'MP3',
    note: d.music_info?.title?.trim() ? `Âm thanh: ${d.music_info.title.trim()}` : 'Chỉ âm thanh (MP3)',
    rawUrl: d.music || d.music_info?.play,
    mimeType: 'audio/mpeg',
    ext: 'mp3',
    hasAudio: true,
  });

  if (qualities.length === 0 && images.length === 0) {
    return null;
  }

  let videoId = d.id;
  if (!videoId) {
    try {
      videoId = extractTikTokVideoId(new URL(resolvedUrl));
    } catch {
      videoId = undefined;
    }
  }

  const author = d.author?.nickname?.trim() || d.author?.unique_id?.trim() || undefined;
  const thumbnail = safeCdnUrl(d.cover) || safeCdnUrl(d.origin_cover) || images[0]?.url;

  return {
    id: videoId,
    platform: 'tiktok',
    sourceUrl,
    resolvedUrl,
    title:
      d.title?.trim() ||
      (videoId
        ? isSlideshow
          ? `TikTok Ảnh ${videoId}`
          : `TikTok Video ${videoId}`
        : isSlideshow
          ? 'TikTok Slideshow'
          : 'TikTok Video'),
    author,
    thumbnail,
    durationSeconds: typeof d.duration === 'number' ? Math.round(d.duration) : undefined,
    qualities,
    ...(images.length > 0 ? { images } : {}),
    extractorUsed: 'tikwm',
  };
}

interface UniversalBitrateItem {
  GearName?: string;
  QualityType?: number;
  PlayAddr?: {
    Width?: number;
    Height?: number;
    UrlList?: string[];
  };
}

interface UniversalImageItem {
  imageURL?: {
    urlList?: string[];
  };
  imageWidth?: number;
  imageHeight?: number;
}

interface UniversalItemStruct {
  id?: string;
  desc?: string;
  author?: {
    uniqueId?: string;
    nickname?: string;
  };
  music?: {
    title?: string;
    playUrl?: string;
  };
  imagePost?: {
    images?: UniversalImageItem[];
    cover?: UniversalImageItem;
  };
  video?: {
    duration?: number;
    width?: number;
    height?: number;
    cover?: string;
    originCover?: string;
    playAddr?: string;
    downloadAddr?: string;
    bitrateInfo?: UniversalBitrateItem[];
  };
}

/** Parses TikTok desktop HTML (`__UNIVERSAL_DATA_FOR_REHYDRATION__`) as fallback. */
export function parseTikTokHtml(
  html: string,
  sourceUrl: string,
  resolvedUrl = sourceUrl
): MediaInfo | null {
  const match = html.match(
    /<script[^>]*id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (!match?.[1]) return null;

  let parsed: {
    __DEFAULT_SCOPE__?: {
      'webapp.video-detail'?: {
        itemInfo?: {
          itemStruct?: UniversalItemStruct;
        };
      };
    };
  };

  try {
    parsed = JSON.parse(match[1]);
  } catch {
    return null;
  }

  const item = parsed.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
  if (!item) return null;

  const images: MediaImage[] = [];
  const seenImages = new Set<string>();
  if (Array.isArray(item.imagePost?.images)) {
    for (const img of item.imagePost.images) {
      const valid = img.imageURL?.urlList?.find((u) => Boolean(safeCdnUrl(u)));
      const normalized = valid ? safeCdnUrl(valid) : undefined;
      if (normalized && !seenImages.has(normalized)) {
        seenImages.add(normalized);
        images.push({
          url: normalized,
          width: img.imageWidth,
          height: img.imageHeight,
        });
      }
    }
  }

  const qualities: VideoQuality[] = [];
  const seen = new Set<string>();

  if (item.video && images.length === 0) {
    const bitrates = Array.isArray(item.video.bitrateInfo)
      ? [...item.video.bitrateInfo].sort(
          (a, b) => (b.PlayAddr?.Height ?? 0) - (a.PlayAddr?.Height ?? 0)
        )
      : [];

    for (const b of bitrates) {
      const height = b.PlayAddr?.Height;
      const width = b.PlayAddr?.Width;
      const minSide = width && height ? Math.min(width, height) : (height ?? 0);
      let label: QualityLabel = 'SD';
      if (minSide >= 1080 && !qualities.some((q) => q.label === 'Full HD')) {
        label = 'Full HD';
      } else if (((height ?? 0) >= 720 || qualities.length === 0) && !qualities.some((q) => q.label === 'HD')) {
        label = 'HD';
      }
      const resolution = width && height ? `${width}x${height}` : undefined;
      const firstValidUrl = b.PlayAddr?.UrlList?.find((u) => Boolean(safeCdnUrl(u)));

      pushUniqueQuality(qualities, seen, {
        label,
        resolution,
        note: 'Trực tiếp từ TikTok',
        rawUrl: firstValidUrl,
        mimeType: 'video/mp4',
        ext: 'mp4',
        hasAudio: true,
      });
    }

    pushUniqueQuality(qualities, seen, {
      label: qualities.length === 0 ? 'HD' : 'SD',
      resolution:
        item.video.width && item.video.height
          ? `${item.video.width}x${item.video.height}`
          : undefined,
      note: 'Không logo',
      rawUrl: item.video.playAddr,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });

    pushUniqueQuality(qualities, seen, {
      label: 'Watermark',
      note: 'Bản tải gốc TikTok',
      rawUrl: item.video.downloadAddr,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  pushUniqueQuality(qualities, seen, {
    label: 'MP3',
    note: item.music?.title?.trim() ? `Âm thanh: ${item.music.title.trim()}` : 'Chỉ âm thanh (MP3)',
    rawUrl: item.music?.playUrl,
    mimeType: 'audio/mpeg',
    ext: 'mp3',
    hasAudio: true,
  });

  if (qualities.length === 0 && images.length === 0) {
    return null;
  }

  const videoId = item.id;
  const author = item.author?.nickname?.trim() || item.author?.uniqueId?.trim() || undefined;
  const coverFromPost = item.imagePost?.cover?.imageURL?.urlList?.find((u) => Boolean(safeCdnUrl(u)));

  return {
    id: videoId,
    platform: 'tiktok',
    sourceUrl,
    resolvedUrl,
    title:
      item.desc?.trim() ||
      (videoId
        ? images.length > 0
          ? `TikTok Ảnh ${videoId}`
          : `TikTok Video ${videoId}`
        : images.length > 0
          ? 'TikTok Slideshow'
          : 'TikTok Video'),
    author,
    thumbnail:
      safeCdnUrl(item.video?.cover) ||
      safeCdnUrl(item.video?.originCover) ||
      (coverFromPost ? safeCdnUrl(coverFromPost) : undefined) ||
      images[0]?.url,
    durationSeconds:
      typeof item.video?.duration === 'number' ? Math.round(item.video.duration) : undefined,
    qualities,
    ...(images.length > 0 ? { images } : {}),
    extractorUsed: 'direct',
  };
}
