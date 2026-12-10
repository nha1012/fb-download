import type { QualityLabel, VideoQuality } from '../types.js';
import { validateFacebookMediaUrl } from '../utils/url.js';

export interface ParsedFacebookHtml {
  title?: string;
  author?: string;
  thumbnail?: string;
  durationSeconds?: number;
  qualities: VideoQuality[];
  requiresLoginHint: boolean;
  unavailableHint: boolean;
}

/** Decodes common HTML entities including decimal and hex numeric entities. */
export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

/** Unescapes a JSON string literal captured from Facebook inline scripts. */
export function unescapeJsonString(raw: string): string {
  try {
    // Wrap in quotes to let JSON.parse decode \uXXXX, \/, \n, etc. accurately
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw
      .replace(/\\\//g, '/')
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16))
      )
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

/** Normalizes a candidate media URL and validates that it points to FB CDN. */
function normalizeCandidateMediaUrl(raw: string): string | undefined {
  if (!raw) return undefined;
  const unescaped = decodeHtmlEntities(unescapeJsonString(raw.trim()));
  if (!unescaped.startsWith('http')) return undefined;
  try {
    const validated = validateFacebookMediaUrl(unescaped);
    return validated.toString();
  } catch {
    return undefined;
  }
}

/** Extracts the first matching JSON string value for any of the given field names. */
function matchJsonStringFields(html: string, fieldNames: string[]): string[] {
  const results: string[] = [];
  for (const field of fieldNames) {
    const regex = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'g');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      if (match[1]) {
        results.push(match[1]);
      }
    }
  }
  return results;
}

/** Extracts meta tag `content` attribute for matching `property` or `name`. */
function matchMetaTag(html: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${escapedKey}["'][^>]+content=["']([^"']+)["']`,
        'i'
      ),
      new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escapedKey}["']`,
        'i'
      ),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) {
        return decodeHtmlEntities(match[1].trim());
      }
    }
  }
  return undefined;
}

function addQualityIfValid(
  map: Map<string, VideoQuality>,
  rawUrl: string,
  label: QualityLabel,
  hasAudio = true,
  extra?: Partial<VideoQuality>
): void {
  const normalized = normalizeCandidateMediaUrl(rawUrl);
  if (!normalized) return;

  // Deduplicate by URL, keeping the higher-priority label if already seen
  if (!map.has(normalized)) {
    map.set(normalized, {
      label,
      url: normalized,
      mimeType: 'video/mp4',
      hasAudio,
      ...extra,
    });
  }
}

interface DashRepresentation {
  url: string;
  mimeType: string;
  width?: number;
  height?: number;
  bandwidth: number;
  qualityLabel?: string;
}

/** Parses Facebook DASH XML manifests (`dash_manifest_xml_string`) for 1080p+ video + audio pairs. */
function extractDashFullHdQualities(html: string): VideoQuality[] {
  const rawManifests = matchJsonStringFields(html, ['dash_manifest_xml_string', 'dash_manifest']);
  if (rawManifests.length === 0) return [];

  for (const rawManifest of rawManifests) {
    const xml = unescapeJsonString(rawManifest);
    const reps: DashRepresentation[] = [];
    const repRegex = /<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi;
    let match: RegExpExecArray | null;

    while ((match = repRegex.exec(xml)) !== null) {
      const attrs = match[1] ?? '';
      const body = match[2] ?? '';
      const baseUrlMatch = body.match(/<BaseURL[^>]*>([\s\S]*?)<\/BaseURL>/i);
      if (!baseUrlMatch?.[1]) continue;

      const normalizedUrl = normalizeCandidateMediaUrl(baseUrlMatch[1]);
      if (!normalizedUrl) continue;

      const mimeType = attrs.match(/\bmimeType=["']([^"']+)["']/i)?.[1]?.toLowerCase() || '';
      const widthAttr = attrs.match(/\bwidth=["'](\d+)["']/i)?.[1];
      const heightAttr = attrs.match(/\bheight=["'](\d+)["']/i)?.[1];
      const bandwidthAttr = attrs.match(/\bbandwidth=["'](\d+)["']/i)?.[1];
      const qualityLabel = attrs.match(/\bFBQualityLabel=["']([^"']+)["']/i)?.[1];

      reps.push({
        url: normalizedUrl,
        mimeType,
        width: widthAttr ? Number(widthAttr) : undefined,
        height: heightAttr ? Number(heightAttr) : undefined,
        bandwidth: bandwidthAttr ? Number(bandwidthAttr) : 0,
        qualityLabel,
      });
    }

    const audioStreams = reps
      .filter((r) => r.mimeType.startsWith('audio/'))
      .sort((a, b) => b.bandwidth - a.bandwidth);
    const bestAudio = audioStreams[0];
    if (!bestAudio) continue;

    const fullHdVideos = reps
      .filter((r) => {
        if (!r.mimeType.startsWith('video/')) return false;
        const minSide =
          r.width && r.height ? Math.min(r.width, r.height) : (r.height ?? r.width ?? 0);
        const labelNum = Number.parseInt(r.qualityLabel || '', 10);
        return minSide >= 1080 || (Number.isFinite(labelNum) && labelNum >= 1080);
      })
      .sort(
        (a, b) =>
          (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0) ||
          b.bandwidth - a.bandwidth
      );

    const bestFullHd = fullHdVideos[0];
    if (bestFullHd) {
      const resolution =
        bestFullHd.width && bestFullHd.height
          ? `${bestFullHd.width}x${bestFullHd.height}`
          : bestFullHd.qualityLabel;
      return [
        {
          label: 'Full HD',
          resolution,
          note: `${bestFullHd.qualityLabel || '1080p'} · Ghép Video + Audio`,
          url: bestFullHd.url,
          audioUrl: bestAudio.url,
          mimeType: 'video/mp4',
          ext: 'mp4',
          hasAudio: true,
        },
      ];
    }
  }

  return [];
}

/** Parses Facebook HTML / inline Relay JSON / meta tags to extract video streams and metadata. */
export function parseFacebookHtml(html: string): ParsedFacebookHtml {
  const qualitiesMap = new Map<string, VideoQuality>();

  // 0. Full HD (1080p+) DASH video + audio pair if present
  for (const dashQuality of extractDashFullHdQualities(html)) {
    if (!qualitiesMap.has(dashQuality.url)) {
      qualitiesMap.set(dashQuality.url, dashQuality);
    }
  }

  // 1. High-definition progressive MP4 fields
  const hdFields = [
    'browser_native_hd_url',
    'playable_url_quality_hd',
    'hd_src_no_ratelimit',
    'hd_src',
  ];
  for (const raw of matchJsonStringFields(html, hdFields)) {
    addQualityIfValid(qualitiesMap, raw, 'HD', true);
  }

  // 2. Standard-definition progressive MP4 fields
  const sdFields = [
    'browser_native_sd_url',
    'playable_url',
    'sd_src_no_ratelimit',
    'sd_src',
  ];
  for (const raw of matchJsonStringFields(html, sdFields)) {
    addQualityIfValid(qualitiesMap, raw, 'SD', true);
  }

  // 3. Fallback OpenGraph video meta tags (common on mbasic / embed / mobile)
  const ogVideo = matchMetaTag(html, ['og:video:secure_url', 'og:video:url', 'og:video']);
  if (ogVideo) {
    addQualityIfValid(qualitiesMap, ogVideo, qualitiesMap.size === 0 ? 'SD' : 'Original', true);
  }

  // 4. Fallback direct <video src="..."> tag (sometimes present on mbasic.facebook.com)
  const videoTagMatch = html.match(/<video[^>]+src=["']([^"']+)["']/i);
  if (videoTagMatch?.[1]) {
    addQualityIfValid(qualitiesMap, videoTagMatch[1], 'SD', true);
  }

  // Extract title
  let title = matchMetaTag(html, ['og:title', 'twitter:title']);
  if (!title) {
    const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleTag?.[1]) title = decodeHtmlEntities(titleTag[1].trim());
  }
  if (!title || /^facebook$/i.test(title) || /^log into facebook/i.test(title)) {
    const messageMatches = matchJsonStringFields(html, ['text']);
    const candidateText = messageMatches
      .map((m) => unescapeJsonString(m).trim())
      .find((t) => t.length > 3 && t.length < 240 && !t.startsWith('http'));
    if (candidateText) title = candidateText;
  }
  if (title) {
    title = title.replace(/\s*\|\s*Facebook\s*$/i, '').trim();
  }

  // Extract author
  let author: string | undefined;
  const ownerMatches = matchJsonStringFields(html, ['ownerName']);
  if (ownerMatches[0]) {
    author = unescapeJsonString(ownerMatches[0]).trim();
  } else {
    const owningProfileMatch = html.match(
      /"owning_profile"\s*:\s*\{[^}]*"name"\s*:\s*"((?:[^"\\]|\\.)*)"/
    );
    if (owningProfileMatch?.[1]) {
      author = unescapeJsonString(owningProfileMatch[1]).trim();
    }
  }

  // Extract thumbnail
  let thumbnail = matchMetaTag(html, ['og:image', 'twitter:image']);
  if (thumbnail) {
    thumbnail = normalizeCandidateMediaUrl(thumbnail);
  }
  if (!thumbnail) {
    const thumbMatch = html.match(
      /"preferred_thumbnail"\s*:\s*\{\s*"image"\s*:\s*\{\s*"uri"\s*:\s*"((?:[^"\\]|\\.)*)"/
    );
    if (thumbMatch?.[1]) {
      thumbnail = normalizeCandidateMediaUrl(thumbMatch[1]);
    }
  }

  // Extract duration
  let durationSeconds: number | undefined;
  const durationMsMatch = html.match(/"playable_duration_in_ms"\s*:\s*(\d+)/);
  if (durationMsMatch?.[1]) {
    durationSeconds = Math.round(Number(durationMsMatch[1]) / 1000);
  } else {
    const lengthSecMatch = html.match(/"length_in_second"\s*:\s*(\d+)/);
    if (lengthSecMatch?.[1]) {
      durationSeconds = Number(lengthSecMatch[1]);
    }
  }

  // Sort qualities: Full HD first, then HD, SD, Original
  const order: Record<QualityLabel, number> = {
    'Full HD': 0,
    HD: 1,
    SD: 2,
    Original: 3,
    Watermark: 4,
    MP3: 5,
  };
  const qualities = [...qualitiesMap.values()].sort(
    (a, b) => order[a.label] - order[b.label]
  );

  // Deduplicate HD vs SD if both labels aren't needed? Keep distinct URLs, ensure at most 1 HD & 1 SD if identical
  const requiresLoginHint =
    /id=["']login_form["']|\/login\/\?next=|you must log in to continue/i.test(html);
  const unavailableHint =
    /this content isn't available right now|video unavailable|content not found/i.test(html);

  return {
    title: title || undefined,
    author: author || undefined,
    thumbnail,
    durationSeconds,
    qualities,
    requiresLoginHint,
    unavailableHint,
  };
}
