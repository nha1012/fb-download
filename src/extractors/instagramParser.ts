import type { MediaImage, MediaInfo, QualityLabel, VideoQuality } from '../types.js';
import { extractInstagramShortcode, validateMediaUrl } from '../utils/url.js';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#x27;|&#39;/g, "'")
    .replace(/&#064;|&#x40;/g, '@')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function safeCdnUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = decodeHtmlEntities(raw.replace(/\\\//g, '/').replace(/\\u0026/gi, '&'));
  if (!cleaned.startsWith('http')) return undefined;
  try {
    return validateMediaUrl(cleaned).toString();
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

function pushUniqueImage(
  list: MediaImage[],
  seen: Set<string>,
  rawUrl?: string,
  width?: number,
  height?: number
): void {
  const valid = safeCdnUrl(rawUrl);
  if (!valid || seen.has(valid)) return;
  seen.add(valid);
  list.push({ url: valid, width, height });
}

interface IgCandidate {
  url?: string;
  width?: number;
  height?: number;
}

interface IgNode {
  id?: string;
  shortcode?: string;
  __typename?: string;
  is_video?: boolean;
  video_url?: string;
  display_url?: string;
  thumbnail_src?: string;
  video_duration?: number;
  dimensions?: { width?: number; height?: number };
  original_width?: number;
  original_height?: number;
  video_versions?: IgCandidate[];
  image_versions2?: { candidates?: IgCandidate[] };
  owner?: { username?: string; full_name?: string };
  user?: { username?: string; full_name?: string };
  caption?: { text?: string } | string;
  edge_media_to_caption?: { edges?: Array<{ node?: { text?: string } }> };
  carousel_media?: IgNode[];
  edge_sidecar_to_children?: { edges?: Array<{ node?: IgNode }> };
}

function pickBestCandidate(candidates?: IgCandidate[]): IgCandidate | undefined {
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  return [...candidates]
    .filter((c) => Boolean(safeCdnUrl(c.url)))
    .sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0];
}

function collectNodeMedia(
  node: IgNode,
  qualities: VideoQuality[],
  seenVideos: Set<string>,
  images: MediaImage[],
  seenImages: Set<string>,
  itemIndex?: number
): void {
  const suffix = typeof itemIndex === 'number' ? ` #${itemIndex + 1}` : '';

  if (Array.isArray(node.video_versions) && node.video_versions.length > 0) {
    const sorted = [...node.video_versions].sort(
      (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)
    );
    for (const v of sorted) {
      const w = v.width;
      const h = v.height;
      const minSide = w && h ? Math.min(w, h) : (w ?? h ?? 0);
      const label: QualityLabel =
        minSide >= 1080 && !qualities.some((q) => q.label === 'Full HD')
          ? 'Full HD'
          : qualities.length === 0
            ? 'HD'
            : 'SD';
      pushUniqueQuality(qualities, seenVideos, {
        label,
        resolution: w && h ? `${w}x${h}` : undefined,
        note: `Instagram Video${suffix}`,
        rawUrl: v.url,
        mimeType: 'video/mp4',
        ext: 'mp4',
        hasAudio: true,
      });
    }
  }

  if (node.video_url) {
    const w = node.dimensions?.width ?? node.original_width;
    const h = node.dimensions?.height ?? node.original_height;
    const minSide = w && h ? Math.min(w, h) : (w ?? h ?? 0);
    const label: QualityLabel =
      minSide >= 1080 && !qualities.some((q) => q.label === 'Full HD')
        ? 'Full HD'
        : qualities.length === 0
          ? 'HD'
          : 'SD';
    pushUniqueQuality(qualities, seenVideos, {
      label,
      resolution: w && h ? `${w}x${h}` : undefined,
      note: `Instagram Video${suffix}`,
      rawUrl: node.video_url,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  const isVideoOnly =
    Boolean(node.is_video || node.video_url || node.video_versions?.length) &&
    typeof itemIndex !== 'number';
  if (!isVideoOnly) {
    const bestImg = pickBestCandidate(node.image_versions2?.candidates);
    pushUniqueImage(
      images,
      seenImages,
      bestImg?.url || node.display_url,
      bestImg?.width ?? node.dimensions?.width ?? node.original_width,
      bestImg?.height ?? node.dimensions?.height ?? node.original_height
    );
  }
}

function buildMediaInfoFromNode(
  node: IgNode,
  sourceUrl: string,
  resolvedUrl: string,
  extractorUsed: MediaInfo['extractorUsed'] = 'direct'
): MediaInfo | null {
  const qualities: VideoQuality[] = [];
  const seenVideos = new Set<string>();
  const images: MediaImage[] = [];
  const seenImages = new Set<string>();

  const sidecarChildren = Array.isArray(node.carousel_media)
    ? node.carousel_media
    : Array.isArray(node.edge_sidecar_to_children?.edges)
      ? node.edge_sidecar_to_children.edges
          .map((e) => e.node)
          .filter((n): n is IgNode => Boolean(n))
      : [];

  if (sidecarChildren.length > 0) {
    sidecarChildren.forEach((child, idx) =>
      collectNodeMedia(child, qualities, seenVideos, images, seenImages, idx)
    );
  } else {
    collectNodeMedia(node, qualities, seenVideos, images, seenImages);
  }

  if (qualities.length === 0 && images.length === 0) {
    return null;
  }

  const captionText =
    typeof node.caption === 'string'
      ? node.caption
      : node.caption?.text || node.edge_media_to_caption?.edges?.[0]?.node?.text;
  const username = node.user?.username || node.owner?.username;
  const fullName = node.user?.full_name || node.owner?.full_name;
  const author = fullName && username ? `${fullName} (@${username})` : username ? `@${username}` : undefined;

  let shortcode = node.shortcode;
  if (!shortcode) {
    try {
      shortcode = extractInstagramShortcode(new URL(resolvedUrl));
    } catch {
      shortcode = undefined;
    }
  }

  const bestThumb = pickBestCandidate(node.image_versions2?.candidates);
  const thumbnail =
    safeCdnUrl(node.display_url) ||
    safeCdnUrl(node.thumbnail_src) ||
    safeCdnUrl(bestThumb?.url) ||
    images[0]?.url;

  return {
    id: shortcode || node.id,
    platform: 'instagram',
    sourceUrl,
    resolvedUrl,
    title:
      captionText?.trim() ||
      (shortcode ? `Instagram ${qualities.length > 0 ? 'Reel' : 'Post'} ${shortcode}` : 'Instagram Media'),
    author,
    thumbnail,
    durationSeconds:
      typeof node.video_duration === 'number' ? Math.round(node.video_duration) : undefined,
    qualities,
    ...(images.length > 0 ? { images } : {}),
    extractorUsed,
  };
}

/** Parses Instagram GraphQL payload (`xdt_shortcode_media` or `shortcode_media`). */
export function parseInstagramGraphqlPayload(
  payload: unknown,
  sourceUrl: string,
  resolvedUrl = sourceUrl
): MediaInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = (payload as { data?: { xdt_shortcode_media?: IgNode; shortcode_media?: IgNode } }).data;
  const node = data?.xdt_shortcode_media || data?.shortcode_media;
  if (!node) return null;
  return buildMediaInfoFromNode(node, sourceUrl, resolvedUrl, 'direct');
}

function pickHighestSrcsetUrl(srcset: string): string | undefined {
  let bestUrl: string | undefined;
  let bestWidth = -1;
  for (const part of srcset.split(',')) {
    const trimmed = part.trim();
    const match = trimmed.match(/^(\S+)\s+(\d+)w$/i);
    if (match) {
      const width = Number.parseInt(match[2], 10);
      if (width > bestWidth) {
        bestWidth = width;
        bestUrl = match[1];
      }
    } else if (!bestUrl && trimmed) {
      bestUrl = trimmed.split(/\s+/)[0];
    }
  }
  return bestUrl;
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
  );
}

/** Parses Instagram `/embed/captioned/` HTML for embedded JSON or SSR image/video/caption nodes. */
export function parseInstagramEmbedHtml(
  html: string,
  sourceUrl: string,
  resolvedUrl = sourceUrl
): { media: MediaInfo | null; unavailableHint: boolean } {
  const unavailableHint =
    /sorry,\s*this\s*page\s*isn't\s*available|link you followed may be broken|post may have been removed/i.test(
      html
    );

  // 1) Try structured embedded JSON if present
  const gqlMatch = html.match(/"gql_data"\s*:\s*(\{[\s\S]*?"shortcode_media"\s*:\s*\{[\s\S]*?\})\s*[,}]/);
  if (gqlMatch?.[1]) {
    try {
      const parsed = JSON.parse(gqlMatch[1]) as { shortcode_media?: IgNode };
      if (parsed.shortcode_media) {
        const media = buildMediaInfoFromNode(parsed.shortcode_media, sourceUrl, resolvedUrl, 'direct');
        if (media) return { media, unavailableHint: false };
      }
    } catch {
      // Fall through to SSR DOM extraction
    }
  }

  const qualities: VideoQuality[] = [];
  const seenVideos = new Set<string>();
  const images: MediaImage[] = [];
  const seenImages = new Set<string>();

  // 2) SSR <video src="..."> or escaped video_url
  for (const match of html.matchAll(/<video[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
    pushUniqueQuality(qualities, seenVideos, {
      label: qualities.length === 0 ? 'HD' : 'SD',
      note: 'Instagram Video',
      rawUrl: match[1],
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  for (const match of html.matchAll(/"video_url"\s*:\s*"([^"]+)"/gi)) {
    pushUniqueQuality(qualities, seenVideos, {
      label: qualities.length === 0 ? 'HD' : 'SD',
      note: 'Instagram Video',
      rawUrl: match[1],
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  // 3) SSR EmbeddedMediaImage tags
  for (const imgTagMatch of html.matchAll(/<img[^>]*class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*>/gi)) {
    const tag = imgTagMatch[0];
    const srcsetMatch = tag.match(/\bsrcset=["']([^"']+)["']/i);
    const srcMatch = tag.match(/\bsrc=["']([^"']+)["']/i);
    const candidateUrl =
      (srcsetMatch?.[1] ? pickHighestSrcsetUrl(decodeHtmlEntities(srcsetMatch[1])) : undefined) ||
      srcMatch?.[1];
    pushUniqueImage(images, seenImages, candidateUrl);
  }

  if (qualities.length === 0 && images.length === 0) {
    return { media: null, unavailableHint };
  }

  const authorMatch =
    html.match(/class=["'][^"']*UsernameText[^"']*["'][^>]*>([^<]+)</i) ||
    html.match(/class=["'][^"']*CaptionUsername[^"']*["'][^>]*>([^<]+)</i);
  const username = authorMatch?.[1] ? decodeHtmlEntities(authorMatch[1]).replace(/^@/, '') : undefined;

  let captionText: string | undefined;
  const captionMatch = html.match(/<div class=["']Caption["'][^>]*>([\s\S]*?)<div class=["']CaptionComments/i);
  if (captionMatch?.[1]) {
    const cleanedHtml = captionMatch[1].replace(/<a[^>]*CaptionUsername[^>]*>[\s\S]*?<\/a>/i, '');
    captionText = stripHtmlTags(cleanedHtml);
  }

  let shortcode: string | undefined;
  try {
    shortcode = extractInstagramShortcode(new URL(resolvedUrl));
  } catch {
    shortcode = undefined;
  }

  // Remember: if this is an embed for a video/reel where Instagram stripped the video stream,
  // don't return only a cover image unless there is genuinely no video indicator — wait:
  // Embeds for video posts include "WatchOnInstagram" or "Watch on Instagram" overlay when blocked!
  const hasVideoOverlayHint = /WatchOnInstagram|Watch on Instagram|video_player/i.test(html);
  const thumbnail = images[0]?.url;

  if (qualities.length === 0 && hasVideoOverlayHint) {
    // Still report unavailable video stream cleanly in extractor so caller can try GraphQL/cookie
    return { media: null, unavailableHint };
  }

  return {
    media: {
      id: shortcode,
      platform: 'instagram',
      sourceUrl,
      resolvedUrl,
      title: captionText || (shortcode ? `Instagram Post ${shortcode}` : 'Instagram Post'),
      author: username ? `@${username}` : undefined,
      thumbnail,
      qualities,
      images,
      extractorUsed: 'direct',
    },
    unavailableHint: false,
  };
}

function extractMetaContent(html: string, property: string): string | undefined {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(pattern);
  const raw = match?.[1] || match?.[2];
  return raw ? decodeHtmlEntities(raw) : undefined;
}

/** Parses Instagram crawler HTML (`og:video`, `og:image`, `og:title`) or inline JSON media nodes. */
export function parseInstagramMetaHtml(
  html: string,
  sourceUrl: string,
  resolvedUrl = sourceUrl
): MediaInfo | null {
  // Check for inline xdt_shortcode_media JSON first (present when authenticated or SSR)
  const xdtMatch = html.match(/"xdt_shortcode_media"\s*:\s*(\{[\s\S]*?"__typename"\s*:[\s\S]*?\})\s*[,}]/);
  if (xdtMatch?.[1]) {
    try {
      const node = JSON.parse(xdtMatch[1]) as IgNode;
      const media = buildMediaInfoFromNode(node, sourceUrl, resolvedUrl, 'direct');
      if (media) return media;
    } catch {
      // Fall through to meta tag parsing
    }
  }

  const qualities: VideoQuality[] = [];
  const seenVideos = new Set<string>();
  const images: MediaImage[] = [];
  const seenImages = new Set<string>();

  const ogVideo =
    extractMetaContent(html, 'og:video:secure_url') || extractMetaContent(html, 'og:video');
  if (ogVideo) {
    pushUniqueQuality(qualities, seenVideos, {
      label: 'HD',
      note: 'Instagram Video',
      rawUrl: ogVideo,
      mimeType: 'video/mp4',
      ext: 'mp4',
      hasAudio: true,
    });
  }

  const ogImage = extractMetaContent(html, 'og:image');
  if (ogImage && qualities.length === 0) {
    pushUniqueImage(images, seenImages, ogImage);
  }

  if (qualities.length === 0 && images.length === 0) {
    return null;
  }

  let shortcode: string | undefined;
  try {
    shortcode = extractInstagramShortcode(new URL(resolvedUrl));
  } catch {
    shortcode = undefined;
  }

  const title =
    extractMetaContent(html, 'og:description') ||
    extractMetaContent(html, 'og:title') ||
    (shortcode ? `Instagram ${shortcode}` : 'Instagram Media');

  return {
    id: shortcode,
    platform: 'instagram',
    sourceUrl,
    resolvedUrl,
    title,
    thumbnail: safeCdnUrl(ogImage) || images[0]?.url,
    qualities,
    ...(images.length > 0 ? { images } : {}),
    extractorUsed: 'direct',
  };
}
