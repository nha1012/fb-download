import type { Request, Response } from 'express';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { promisify } from 'node:util';
import { getFfmpegBinary } from './muxProxy.js';
import { AppError } from '../types.js';
import { ConcurrencyLimiter } from '../utils/semaphore.js';
import { sanitizeFilename } from '../utils/url.js';

const execFileAsync = promisify(execFile);

export const MAX_CLEAN_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB max upload
const cleanLimiter = new ConcurrencyLimiter(2, 4);

export interface CleanVideoOptions {
  filename?: string;
  delogoGemini?: boolean;
  delogoPosition?: 'br' | 'tr' | 'bl' | 'tl';
  cropBorder?: boolean;
  breakSynthId?: boolean;
  stripMetadata?: boolean;
  resampleAudio?: boolean;
}

/** Extracts effective display video resolution (accounting for rotation) via FFmpeg stderr probe. */
async function getVideoDimensions(
  inputPath: string,
  ffmpegBin: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    execFile(ffmpegBin, ['-i', inputPath], { maxBuffer: 2 * 1024 * 1024 }, (_err, _stdout, stderr) => {
      const output = stderr || '';
      const match = output.match(/Stream.*Video:.*,\s*(\d{2,5})x(\d{2,5})/);
      if (match) {
        let width = parseInt(match[1], 10);
        let height = parseInt(match[2], 10);
        // FFmpeg auto-rotates frames before applying -vf filters; swap dims for ±90°/270° rotation
        const rotMatch =
          output.match(/displaymatrix:\s*rotation\s+of\s+(-?\d+(?:\.\d+)?)\s+degrees/i) ||
          output.match(/rotate\s*:\s*(-?\d+)/i);
        if (rotMatch) {
          const deg = Math.abs(Math.round(parseFloat(rotMatch[1]))) % 360;
          if (deg === 90 || deg === 270) {
            [width, height] = [height, width];
          }
        }
        resolve({ width, height });
      } else {
        resolve({ width: 1080, height: 1920 });
      }
    });
  });
}

/** Streams uploaded video to disk while strictly enforcing the size cap. */
async function saveStreamWithLimit(
  req: Request,
  destPath: string,
  maxBytes: number,
  signal: AbortSignal
): Promise<number> {
  const contentLength = Number(req.headers['content-length']);
  if (contentLength === 0) {
    throw new AppError('File upload rỗng. Vui lòng chọn file video hợp lệ.', 400, 'EMPTY_FILE');
  }
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AppError(
      `File upload vượt quá giới hạn cho phép (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  let received = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > maxBytes) {
        callback(
          new AppError(
            `File upload vượt quá giới hạn cho phép (${Math.round(maxBytes / (1024 * 1024))} MB).`,
            413,
            'FILE_TOO_LARGE'
          )
        );
        return;
      }
      callback(null, chunk);
    },
  });

  await pipeline(req, limiter, createWriteStream(destPath), { signal });
  if (received === 0) {
    throw new AppError('File upload rỗng. Vui lòng chọn file video hợp lệ.', 400, 'EMPTY_FILE');
  }
  return received;
}

/** Processes a video to strip AI metadata, break SynthID digital fingerprints, and crop margins. */
export async function cleanVideoFile(
  req: Request,
  res: Response,
  options: CleanVideoOptions = {}
): Promise<void> {
  const ffmpegBin = getFfmpegBinary();
  if (!ffmpegBin) {
    throw new AppError('Server chưa có FFmpeg để xử lý video.', 501, 'FFMPEG_UNAVAILABLE');
  }

  await cleanLimiter.run(async () => {
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClose);

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ai-clean-'));
    const inputPath = path.join(tempDir, 'input.mp4');
    const outputPath = path.join(tempDir, 'cleaned.mp4');

    try {
      await saveStreamWithLimit(req, inputPath, MAX_CLEAN_UPLOAD_BYTES, controller.signal);

      const vfParts: string[] = [];
      const delogoGemini = options.delogoGemini !== false;
      const cropBorder = options.cropBorder === true;
      const breakSynthId = options.breakSynthId !== false;
      const stripMetadata = options.stripMetadata !== false;
      const resampleAudio = options.resampleAudio !== false;

      if (delogoGemini) {
        const { width, height } = await getVideoDimensions(inputPath, ffmpegBin);
        const pos = options.delogoPosition || 'br';
        let boxW = 85;
        let boxH = 85;
        let boxX = 0;
        let boxY = 0;

        if (width <= height) {
          // Vertical / Portrait video (9:16, e.g. 1080x1920)
          // Optimized clear-band fit around Gemini star to eliminate cross-artifact and minimize smudge
          const scaleW = width / 1080;
          const scaleH = height / 1920;
          boxW = Math.max(28, Math.round(80 * scaleW));
          boxH = Math.max(30, Math.round(84 * scaleH));
          const relX = Math.round(width * 0.798);
          const relY = Math.round(height * 0.882);

          if (pos === 'tr') {
            boxX = relX;
            boxY = Math.round(height * 0.05);
          } else if (pos === 'bl') {
            boxX = Math.round(width * 0.05);
            boxY = relY;
          } else if (pos === 'tl') {
            boxX = Math.round(width * 0.05);
            boxY = Math.round(height * 0.05);
          } else {
            // 'br' (Gemini / Veo default: bottom right)
            boxX = relX;
            boxY = relY;
          }
        } else {
          // Horizontal / Landscape video (16:9, e.g. 1920x1080)
          const scaleW = width / 1920;
          const scaleH = height / 1080;
          boxW = Math.max(28, Math.round(70 * scaleW));
          boxH = Math.max(28, Math.round(74 * scaleH));
          const relX = Math.round(width * 0.918);
          const relY = Math.round(height * 0.89);

          if (pos === 'tr') {
            boxX = relX;
            boxY = Math.round(height * 0.05);
          } else if (pos === 'bl') {
            boxX = Math.round(width * 0.05);
            boxY = relY;
          } else if (pos === 'tl') {
            boxX = Math.round(width * 0.05);
            boxY = Math.round(height * 0.05);
          } else {
            // 'br'
            boxX = relX;
            boxY = relY;
          }
        }

        // Keep strictly inside boundaries with >=1px border on all 4 sides (required by FFmpeg delogo)
        boxW = Math.max(4, Math.min(boxW, Math.max(4, width - 3)));
        boxH = Math.max(4, Math.min(boxH, Math.max(4, height - 3)));
        boxX = Math.max(1, Math.min(boxX, width - boxW - 1));
        boxY = Math.max(1, Math.min(boxY, height - boxH - 1));

        if (width >= 16 && height >= 16) {
          vfParts.push(`delogo=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}`);
        }
      }

      if (cropBorder) {
        // Crop 1.5% margins (ensuring even dimensions for H.264 compatibility)
        vfParts.push(
          'crop=trunc(in_w*0.985/2)*2:trunc(in_h*0.985/2)*2:(in_w-trunc(in_w*0.985/2)*2)/2:(in_h-trunc(in_h*0.985/2)*2)/2'
        );
      }

      if (breakSynthId) {
        // Micro-noise + subtle color matrix adjustment to break digital AI fingerprint / SynthID matrices
        vfParts.push('noise=alls=1:allf=t', 'eq=contrast=1.008:brightness=0.002:saturation=1.01');
      }

      const ffmpegArgs: string[] = ['-y', '-i', inputPath];

      if (vfParts.length > 0) {
        ffmpegArgs.push('-vf', vfParts.join(','));
      }

      if (resampleAudio) {
        ffmpegArgs.push(
          '-af',
          'aresample=44100,asetrate=44100*1.0005,aresample=44100,atempo=1/1.0005',
          '-c:a',
          'aac',
          '-b:a',
          '128k'
        );
      } else {
        ffmpegArgs.push('-c:a', 'copy');
      }

      ffmpegArgs.push(
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p'
      );

      if (stripMetadata) {
        ffmpegArgs.push('-map_metadata', '-1', '-fflags', '+bitexact');
      }

      ffmpegArgs.push('-movflags', '+faststart', outputPath);

      try {
        await execFileAsync(ffmpegBin, ffmpegArgs, {
          timeout: 180_000,
          maxBuffer: 10 * 1024 * 1024,
          signal: controller.signal,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        const stderrTail =
          err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
            ? err.stderr.slice(-800)
            : String(err);
        console.error('[cleanVideoFile] FFmpeg error:', stderrTail);
        throw new AppError(
          'Không thể xử lý file video. File tải lên có thể bị hỏng hoặc định dạng không hợp lệ.',
          400,
          'INVALID_VIDEO_FILE'
        );
      }

      const fileStat = await stat(outputPath);
      const rawBase = options.filename ? options.filename.replace(/\.[^/.]+$/, '') : 'video-sach-ai';
      const safeBase = sanitizeFilename(rawBase, 'video-sach-ai');
      const finalName = `${safeBase}-clean.mp4`;
      const encodedName = encodeURIComponent(finalName);
      const asciiFallback = finalName.replace(/[^\x20-\x7E]/g, '_') || 'video-clean.mp4';

      res.status(200);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(fileStat.size));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
      );

      await pipeline(createReadStream(outputPath), res);
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      throw error;
    } finally {
      res.off('close', onClose);
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}
