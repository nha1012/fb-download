import type { Request, Response } from 'express';
import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { AppError } from '../types.js';
import { ConcurrencyLimiter } from '../utils/semaphore.js';
import { resolveMediaReferer, sanitizeFilename, validateMediaUrl } from '../utils/url.js';

const execFileAsync = promisify(execFile);

const PROXY_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_STREAM_BYTES = 150 * 1024 * 1024; // 150 MB per DASH stream cap
const MAX_TRANSCODE_BYTES = 50 * 1024 * 1024; // 50 MB cap for HEVC -> H.264 CPU transcode
const muxLimiter = new ConcurrencyLimiter(2, 6);

export function getFfmpegBinary(): string | null {
  const envBin = process.env.FFMPEG_PATH?.trim();
  if (envBin) return envBin;
  const bin = ffmpegStatic as unknown;
  return typeof bin === 'string' && bin.length > 0 ? bin : null;
}

async function downloadToFile(
  rawUrl: string,
  destPath: string,
  signal: AbortSignal,
  maxBytes = MAX_STREAM_BYTES
): Promise<void> {
  const validated = validateMediaUrl(rawUrl);
  const referer = resolveMediaReferer(validated.hostname);

  const res = await fetch(validated.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': PROXY_USER_AGENT,
      Referer: referer,
    },
    redirect: 'follow',
    signal,
  });

  if (res.url) {
    validateMediaUrl(res.url);
  }

  if (!res.ok || !res.body) {
    throw new AppError(
      `CDN trả về lỗi ${res.status} khi tải luồng media.`,
      res.status === 403 || res.status === 410 ? 410 : 502,
      'UPSTREAM_MEDIA_ERROR'
    );
  }

  const contentLength = Number(res.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AppError(
      'Video vượt quá giới hạn dung lượng xử lý trên server. Vui lòng dùng bản tải trực tiếp.',
      413,
      'MEDIA_TOO_LARGE'
    );
  }

  let received = 0;
  const sizeGuard = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > maxBytes) {
        callback(
          new AppError(
            'Video vượt quá giới hạn dung lượng xử lý trên server. Vui lòng dùng bản tải trực tiếp.',
            413,
            'MEDIA_TOO_LARGE'
          )
        );
        return;
      }
      callback(null, chunk);
    },
  });

  const nodeStream = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  await pipeline(nodeStream, sizeGuard, createWriteStream(destPath), { signal });
}

export interface MuxOptions {
  videoUrl: string;
  audioUrl: string;
  filename?: string;
}

export interface AudioExtractOptions {
  mediaUrl: string;
  filename?: string;
}

async function runFfmpegDownloadStream(
  req: Request,
  res: Response,
  config: {
    prefix: string;
    outputName: string;
    contentType: string;
    fallbackFilename: string;
    ext: 'mp4' | 'mp3';
    task: (ffmpegBin: string, tempDir: string, outputPath: string, signal: AbortSignal) => Promise<void>;
  }
): Promise<void> {
  const ffmpegBin = getFfmpegBinary();
  if (!ffmpegBin) {
    throw new AppError('Server chưa có FFmpeg để xử lý media.', 501, 'FFMPEG_UNAVAILABLE');
  }

  await muxLimiter.run(async () => {
    const controller = new AbortController();
    const onClose = () => controller.abort();
    req.on('close', onClose);

    const tempDir = await mkdtemp(path.join(os.tmpdir(), config.prefix));
    const outputPath = path.join(tempDir, config.outputName);

    try {
      await config.task(ffmpegBin, tempDir, outputPath, controller.signal);

      const fileStat = await stat(outputPath);
      const base = sanitizeFilename(config.fallbackFilename, config.ext === 'mp3' ? 'audio-mp3' : 'fullhd-video');
      const asciiFallback =
        base.replace(/[^\x20-\x7E]/g, '_') || (config.ext === 'mp3' ? 'audio-mp3' : 'fullhd-video');
      const encodedName = encodeURIComponent(`${base}.${config.ext}`);

      res.status(200);
      res.setHeader('Content-Type', config.contentType);
      res.setHeader('Content-Length', String(fileStat.size));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}.${config.ext}"; filename*=UTF-8''${encodedName}`
      );

      await pipeline(createReadStream(outputPath), res);
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      throw error;
    } finally {
      req.off('close', onClose);
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}

/** Downloads separate DASH video & audio streams, muxes via FFmpeg (-c copy), and streams MP4. */
export async function streamMuxedMp4(
  req: Request,
  res: Response,
  options: MuxOptions
): Promise<void> {
  validateMediaUrl(options.videoUrl);
  validateMediaUrl(options.audioUrl);

  await runFfmpegDownloadStream(req, res, {
    prefix: 'fb-mux-',
    outputName: 'output.mp4',
    contentType: 'video/mp4',
    fallbackFilename: options.filename || 'fullhd-video',
    ext: 'mp4',
    task: async (ffmpegBin, tempDir, outputPath, signal) => {
      const videoPath = path.join(tempDir, 'video.mp4');
      const audioPath = path.join(tempDir, 'audio.mp4');
      await Promise.all([
        downloadToFile(options.videoUrl, videoPath, signal),
        downloadToFile(options.audioUrl, audioPath, signal),
      ]);
      await execFileAsync(
        ffmpegBin,
        ['-y', '-i', videoPath, '-i', audioPath, '-c', 'copy', '-movflags', '+faststart', outputPath],
        { timeout: 60_000, signal }
      );
    },
  });
}

/** Downloads a media stream and extracts MP3 audio using FFmpeg (`libmp3lame`). */
export async function streamMp3FromMedia(
  req: Request,
  res: Response,
  options: AudioExtractOptions
): Promise<void> {
  validateMediaUrl(options.mediaUrl);

  await runFfmpegDownloadStream(req, res, {
    prefix: 'fb-mp3-',
    outputName: 'output.mp3',
    contentType: 'audio/mpeg',
    fallbackFilename: options.filename || 'audio-mp3',
    ext: 'mp3',
    task: async (ffmpegBin, tempDir, outputPath, signal) => {
      const inputPath = path.join(tempDir, 'source.mp4');
      await downloadToFile(options.mediaUrl, inputPath, signal);
      await execFileAsync(
        ffmpegBin,
        ['-y', '-i', inputPath, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', outputPath],
        { timeout: 60_000, signal }
      );
    },
  });
}

/** Downloads an HEVC/TikTok video stream and transcodes to widely compatible H.264/AAC MP4. */
export async function streamCompatibleH264Mp4(
  req: Request,
  res: Response,
  options: AudioExtractOptions
): Promise<void> {
  validateMediaUrl(options.mediaUrl);

  await runFfmpegDownloadStream(req, res, {
    prefix: 'tt-h264-',
    outputName: 'output.mp4',
    contentType: 'video/mp4',
    fallbackFilename: options.filename || 'tiktok-h264',
    ext: 'mp4',
    task: async (ffmpegBin, tempDir, outputPath, signal) => {
      const inputPath = path.join(tempDir, 'source.mp4');
      await downloadToFile(options.mediaUrl, inputPath, signal, MAX_TRANSCODE_BYTES);
      await execFileAsync(
        ffmpegBin,
        [
          '-y',
          '-i',
          inputPath,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '22',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-threads',
          '2',
          '-movflags',
          '+faststart',
          outputPath,
        ],
        { timeout: 90_000, signal }
      );
    },
  });
}
