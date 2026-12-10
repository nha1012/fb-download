import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { extractMedia } from './extractors/index.js';
import { isYtDlpAvailable } from './extractors/ytDlpExtractor.js';
import { streamMedia } from './services/downloadProxy.js';
import {
  getFfmpegBinary,
  streamCompatibleH264Mp4,
  streamMp3FromMedia,
  streamMuxedMp4,
} from './services/muxProxy.js';
import { cleanVideoFile } from './services/videoCleaner.js';
import { AppError } from './types.js';
import { createRateLimiter } from './utils/rateLimit.js';
import {
  buildSitemapXml,
  extractVerificationToken,
  renderSeoHtml,
  sanitizeGaMeasurementId,
  sanitizeIndexNowKey,
  sanitizeVerificationFilename,
  SEO_LANDING_PAGES,
} from './utils/seo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const INDEX_TEMPLATE = readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

function resolveOrigin(req: Request): string {
  const configuredSiteUrl = process.env.SITE_URL?.trim();
  if (configuredSiteUrl && /^https?:\/\//i.test(configuredSiteUrl)) {
    return configuredSiteUrl.replace(/\/+$/, '');
  }

  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.length > 0
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'https';
  const host = req.get('host') || 'localhost:3005';
  return `${proto}://${host}`;
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const sendRenderedIndex = (req: Request, res: Response) => {
    const html = renderSeoHtml(
      INDEX_TEMPLATE,
      resolveOrigin(req),
      {
        googleSiteVerification: process.env.GOOGLE_SITE_VERIFICATION,
        gaMeasurementId: process.env.GA_MEASUREMENT_ID,
      },
      req.path === '/index.html' ? '/' : req.path
    );
    res.setHeader('Cache-Control', 'no-cache');
    res.type('text/html; charset=utf-8').send(html);
  };

  for (const page of SEO_LANDING_PAGES) {
    app.get(page.path, sendRenderedIndex);
  }
  app.get('/index.html', sendRenderedIndex);
  app.get('/xoa-watermark-ai', (req: Request, res: Response) => {
    res.redirect(301, '/lam-sach-video-ai');
  });

  // Optional IndexNow key file verification via env INDEXNOW_KEY
  app.get(/^\/([A-Za-z0-9-]{8,128})\.txt$/, (req: Request, res: Response, next: NextFunction) => {
    const expected = sanitizeIndexNowKey(process.env.INDEXNOW_KEY);
    const requested = req.params[0];
    if (expected && requested && requested === expected) {
      res.type('text/plain; charset=utf-8').send(expected);
      return;
    }
    next();
  });

  // Optional Google Search Console HTML file verification via env GOOGLE_VERIFICATION_FILE
  app.get(/^\/(google[a-f0-9]+\.html)$/i, (req: Request, res: Response, next: NextFunction) => {
    const expected = sanitizeVerificationFilename(process.env.GOOGLE_VERIFICATION_FILE);
    const requested = req.params[0];
    if (expected && requested && requested.toLowerCase() === expected.toLowerCase()) {
      res.type('text/plain; charset=utf-8').send(`google-site-verification: ${expected}`);
      return;
    }
    next();
  });

  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      maxAge: '1h',
    })
  );

  const extractLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    message: 'Bạn thao tác hơi nhanh. Vui lòng đợi vài giây rồi thử lại.',
  });

  const proxyLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    message: 'Quá nhiều lượt tải qua máy chủ trong 1 phút. Vui lòng thử lại sau.',
  });

  const muxLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 6,
    message: 'Bạn đang ghép quá nhiều video Full HD liên tiếp. Vui lòng đợi 1 phút.',
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolveOrigin(req);
    res.type('text/plain; charset=utf-8');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`);
  });

  const serveSitemap = (req: Request, res: Response) => {
    const origin = resolveOrigin(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/xml; charset=utf-8');
    res.send(buildSitemapXml(origin));
  };

  app.get('/sitemap.xml', serveSitemap);
  app.get('/sitemap', serveSitemap);

  // Catch malformed sitemap requests (e.g. accidentally pasting full URL into GSC input field)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === 'GET' &&
      (req.path.toLowerCase().endsWith('sitemap.xml') || req.path.toLowerCase().endsWith('/sitemap'))
    ) {
      serveSitemap(req, res);
      return;
    }
    next();
  });

  app.get('/api/health', async (_req: Request, res: Response) => {
    const ytDlpAvailable = await isYtDlpAvailable();
    res.json({
      ok: true,
      ytDlpAvailable,
      ffmpegAvailable: Boolean(getFfmpegBinary()),
      seoConfigured: {
        searchConsole: Boolean(
          extractVerificationToken(process.env.GOOGLE_SITE_VERIFICATION) ||
            sanitizeVerificationFilename(process.env.GOOGLE_VERIFICATION_FILE)
        ),
        analytics: Boolean(sanitizeGaMeasurementId(process.env.GA_MEASUREMENT_ID)),
      },
    });
  });

  app.post(
    '/api/extract',
    extractLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { url, preferYtDlp, cookie } = (req.body ?? {}) as {
          url?: unknown;
          preferYtDlp?: unknown;
          cookie?: unknown;
        };

        if (typeof url !== 'string') {
          throw new AppError('Trường "url" phải là chuỗi hợp lệ.', 400, 'INVALID_BODY');
        }

        const result = await extractMedia(url, {
          preferYtDlp: preferYtDlp === true,
          cookie: typeof cookie === 'string' ? cookie : undefined,
        });

        res.json({ ok: true, data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  app.get('/api/proxy', proxyLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const mediaUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const filename = typeof req.query.filename === 'string' ? req.query.filename : undefined;
      const asDownload = req.query.download === '1' || req.query.download === 'true';
      const kind =
        req.query.kind === 'image'
          ? 'image'
          : req.query.kind === 'audio'
            ? 'audio'
            : 'video';
      const rawExt = typeof req.query.ext === 'string' ? req.query.ext.toLowerCase() : '';
      const ext =
        rawExt === 'mp3' || rawExt === 'jpg' || rawExt === 'webp' || rawExt === 'png'
          ? rawExt
          : kind === 'image'
            ? 'jpg'
            : kind === 'audio'
              ? 'mp3'
              : 'mp4';

      if (!mediaUrl) {
        throw new AppError('Thiếu tham số url.', 400, 'MISSING_URL');
      }

      await streamMedia(req, res, {
        mediaUrl,
        filename,
        asDownload,
        kind,
        ext,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/mux', muxLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const videoUrl = typeof req.query.videoUrl === 'string' ? req.query.videoUrl : '';
      const audioUrl = typeof req.query.audioUrl === 'string' ? req.query.audioUrl : '';
      const filename = typeof req.query.filename === 'string' ? req.query.filename : undefined;

      if (!videoUrl || !audioUrl) {
        throw new AppError('Thiếu tham số videoUrl hoặc audioUrl.', 400, 'MISSING_MUX_PARAMS');
      }

      await streamMuxedMp4(req, res, {
        videoUrl,
        audioUrl,
        filename,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/audio', muxLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const mediaUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const filename = typeof req.query.filename === 'string' ? req.query.filename : undefined;

      if (!mediaUrl) {
        throw new AppError('Thiếu tham số url.', 400, 'MISSING_AUDIO_PARAMS');
      }

      await streamMp3FromMedia(req, res, {
        mediaUrl,
        filename,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/h264', muxLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const mediaUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const filename = typeof req.query.filename === 'string' ? req.query.filename : undefined;

      if (!mediaUrl) {
        throw new AppError('Thiếu tham số url.', 400, 'MISSING_H264_PARAMS');
      }

      await streamCompatibleH264Mp4(req, res, {
        mediaUrl,
        filename,
      });
    } catch (error) {
      next(error);
    }
  });

  const cleanVideoLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 10,
    message: 'Bạn thao tác làm sạch video hơi nhanh. Vui lòng đợi 1 phút rồi thử lại.',
  });

  app.post('/api/clean-video', cleanVideoLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filename =
        typeof req.query.filename === 'string'
          ? req.query.filename
          : typeof req.headers['x-filename'] === 'string'
            ? decodeURIComponent(req.headers['x-filename'])
            : undefined;

      const delogoGemini = req.query.delogo !== '0' && req.query.delogo !== 'false';
      const delogoPos =
        typeof req.query.delogopos === 'string' && ['br', 'tr', 'bl', 'tl'].includes(req.query.delogopos)
          ? (req.query.delogopos as 'br' | 'tr' | 'bl' | 'tl')
          : 'br';
      const cropBorder = req.query.crop === '1' || req.query.crop === 'true';
      const breakSynthId = req.query.synthid !== '0' && req.query.synthid !== 'false';
      const stripMetadata = req.query.meta !== '0' && req.query.meta !== 'false';
      const resampleAudio = req.query.audio !== '0' && req.query.audio !== 'false';

      await cleanVideoFile(req, res, {
        filename,
        delogoGemini,
        delogoPosition: delogoPos,
        cropBorder,
        breakSynthId,
        stripMetadata,
        resampleAudio,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/qr', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || rawUrl.length > 1000) {
        throw new AppError('URL QR không hợp lệ.', 400, 'INVALID_QR_URL');
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        throw new AppError('URL QR không hợp lệ.', 400, 'INVALID_QR_URL');
      }

      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new AppError('Chỉ hỗ trợ URL HTTP/HTTPS cho mã QR.', 400, 'INVALID_QR_URL');
      }

      const svg = await QRCode.toString(parsed.toString(), {
        type: 'svg',
        margin: 1,
        width: 200,
        color: {
          dark: '#09090b',
          light: '#ffffff',
        },
      });
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.type('image/svg+xml; charset=utf-8').send(svg);
    } catch (error) {
      next(error);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;

    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        ok: false,
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }

    const message =
      err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định trên máy chủ.';
    res.status(500).json({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    });
  });

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const port = Number(process.env.PORT) || 3005;
  const app = createApp();
  app.listen(port, () => {
    console.log(`TaiVideoNhanh running at http://localhost:${port}`);
  });
}
