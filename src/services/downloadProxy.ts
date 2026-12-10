import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AppError } from '../types.js';
import { resolveMediaReferer, sanitizeFilename, validateMediaUrl } from '../utils/url.js';

const PROXY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface ProxyOptions {
  mediaUrl: string;
  filename?: string;
  asDownload?: boolean;
  kind?: 'video' | 'audio' | 'image';
  ext?: 'mp4' | 'mp3' | 'jpg' | 'webp' | 'png';
}

/** Streams a validated Facebook, TikTok, or Instagram CDN media file to the HTTP client. */
export async function streamMedia(
  req: Request,
  res: Response,
  options: ProxyOptions
): Promise<void> {
  const validatedUrl = validateMediaUrl(options.mediaUrl);
  const referer = resolveMediaReferer(validatedUrl.hostname);

  const upstreamHeaders: Record<string, string> = {
    'User-Agent': PROXY_USER_AGENT,
    Referer: referer,
  };

  if (options.kind !== 'image' && req.headers.range) {
    upstreamHeaders.Range = req.headers.range;
  }

  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.on('close', onClose);

  try {
    const upstream = await fetch(validatedUrl.toString(), {
      method: 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (upstream.url) {
      validateMediaUrl(upstream.url);
    }

    if (!upstream.ok && upstream.status !== 206) {
      throw new AppError(
        `CDN trả về lỗi ${upstream.status} khi tải media.`,
        upstream.status === 403 || upstream.status === 410 ? 410 : 502,
        'UPSTREAM_MEDIA_ERROR'
      );
    }

    if (!upstream.body) {
      throw new AppError('Không nhận được dữ liệu stream từ CDN.', 502, 'EMPTY_STREAM');
    }

    res.status(upstream.status);

    const fallbackContentType =
      options.kind === 'image'
        ? 'image/jpeg'
        : options.kind === 'audio' || options.ext === 'mp3'
          ? 'audio/mpeg'
          : 'video/mp4';

    const contentType = upstream.headers.get('content-type') || fallbackContentType;
    res.setHeader('Content-Type', contentType);

    const passHeaders = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
    for (const headerName of passHeaders) {
      const value = upstream.headers.get(headerName);
      if (value) res.setHeader(headerName, value);
    }

    if (options.asDownload) {
      const ext =
        options.ext ||
        (options.kind === 'audio' ? 'mp3' : options.kind === 'image' ? 'jpg' : 'mp4');
      const fallbackBase = options.kind === 'image' ? 'downloaded-image' : 'downloaded-video';
      const base = sanitizeFilename(options.filename || fallbackBase, fallbackBase);
      const asciiFallback = base.replace(/[^\x20-\x7E]/g, '_') || fallbackBase;
      const encodedName = encodeURIComponent(`${base}.${ext}`);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}.${ext}"; filename*=UTF-8''${encodedName}`
      );
    }

    const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(nodeStream, res);
  } catch (error) {
    if (controller.signal.aborted) {
      return;
    }
    throw error;
  } finally {
    req.off('close', onClose);
  }
}

/** Backwards-compatible alias for `streamMedia`. */
export const streamFacebookMedia = streamMedia;
