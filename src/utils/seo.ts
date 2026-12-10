export type SeoPlatformHint = 'auto' | 'facebook' | 'tiktok' | 'instagram';

export interface SeoLandingPage {
  path:
    | '/'
    | '/tai-video-facebook'
    | '/tai-video-tiktok-khong-logo'
    | '/tai-video-instagram'
    | '/tach-nhac-mp3'
    | '/lam-sach-video-ai';
  platformHint: SeoPlatformHint;
  title: string;
  description: string;
  keywords: string;
  heroPill: string;
  heroTitle: string;
  heroSubtitle: string;
  breadcrumbName: string;
  priority: string;
}

export const SEO_LANDING_PAGES: readonly SeoLandingPage[] = [
  {
    path: '/',
    platformHint: 'auto',
    title: 'Tải Video Nhanh — Facebook Reel, TikTok Không Logo & Instagram Full HD',
    description:
      'Công cụ tải video Facebook Reel, TikTok không logo, TikTok Slideshow ảnh, Instagram Reels/Ảnh chất lượng Full HD 1080p và tách nhạc MP3 FFmpeg miễn phí trực tuyến.',
    keywords:
      'tải video facebook, tải reel facebook, tải video tiktok không logo, tải ảnh tiktok slideshow, tải video instagram reels, tải nhạc mp3, download video full hd, tải video nhanh',
    heroPill: 'Miễn phí · Không logo · Full HD 1080p & MP3',
    heroTitle: 'Tải Video Facebook, TikTok & Instagram',
    heroSubtitle:
      'Dán liên kết để lưu video chất lượng <strong>Full HD 1080p</strong> không dính watermark, bộ ảnh <strong>Slideshow</strong> và tách nhạc <strong>MP3</strong> chỉ trong vài giây.',
    breadcrumbName: 'Trang chủ',
    priority: '1.0',
  },
  {
    path: '/tai-video-facebook',
    platformHint: 'facebook',
    title: 'Tải Video Facebook & Facebook Reel Full HD 1080p Có Tiếng — Miễn Phí',
    description:
      'Tải video Facebook, Facebook Reels, Facebook Watch chất lượng gốc Full HD 1080p có tiếng (FFmpeg), HD 720p, SD và tách nhạc MP3 nhanh chóng không cần cài app.',
    keywords:
      'tải video facebook, tải reel facebook, download video facebook 1080p, lưu video facebook watch, tải video fb về điện thoại',
    heroPill: 'Facebook Video · Reels · Watch Full HD 1080p',
    heroTitle: 'Tải Video Facebook & Reels Full HD',
    heroSubtitle:
      'Lưu nhanh <strong>Facebook Reels</strong>, <strong>Watch</strong> và bài viết công khai ở độ phân giải gốc 1080p có tiếng, kèm tách nhạc <strong>MP3</strong>.',
    breadcrumbName: 'Tải Video Facebook',
    priority: '0.9',
  },
  {
    path: '/tai-video-tiktok-khong-logo',
    platformHint: 'tiktok',
    title: 'Tải Video TikTok Không Logo (No Watermark) & Slideshow Ảnh HD — Miễn Phí',
    description:
      'Lưu video TikTok không dính logo ID, tải trọn bộ ảnh TikTok Slideshow rõ nét và tải nhạc nền MP3 miễn phí trực tiếp trên iPhone, Android và máy tính.',
    keywords:
      'tải video tiktok không logo, download tiktok no watermark, tải ảnh tiktok slideshow, tải nhạc tiktok mp3, lưu video tiktok hd',
    heroPill: 'TikTok Không Logo · Slideshow Ảnh · MP3',
    heroTitle: 'Tải Video TikTok Không Logo Full HD',
    heroSubtitle:
      'Lấy video <strong>TikTok sạch không watermark</strong>, tải trọn bộ ảnh <strong>Slideshow</strong> rõ nét và tách nhạc nền <strong>MP3</strong> chỉ trong một chạm.',
    breadcrumbName: 'Tải TikTok Không Logo',
    priority: '0.9',
  },
  {
    path: '/tai-video-instagram',
    platformHint: 'instagram',
    title: 'Tải Video Instagram Reels, Ảnh & Carousel Full HD — Miễn Phí',
    description:
      'Công cụ tải video Instagram Reels, ảnh bài viết và bộ ảnh Carousel độ phân giải gốc miễn phí trên trình duyệt, không cần cài ứng dụng.',
    keywords:
      'tải video instagram, tải instagram reels, download ảnh instagram carousel, lưu video ig về điện thoại',
    heroPill: 'Instagram Reels · Ảnh · Carousel HD',
    heroTitle: 'Tải Video Instagram Reels & Bộ Ảnh',
    heroSubtitle:
      'Lưu nhanh <strong>Instagram Reels</strong>, ảnh độ nét cao và toàn bộ slide <strong>Carousel</strong> về điện thoại hoặc máy tính.',
    breadcrumbName: 'Tải Video Instagram',
    priority: '0.9',
  },
  {
    path: '/tach-nhac-mp3',
    platformHint: 'auto',
    title: 'Tách Nhạc MP3 Từ Video Facebook, TikTok & Instagram Online Miễn Phí',
    description:
      'Chuyển đổi và tách âm thanh MP3 từ video Facebook Reel, TikTok và Instagram trực tiếp bằng FFmpeg tốc độ cao, tải ngay về điện thoại.',
    keywords:
      'tách nhạc mp3 từ video, tải nhạc tiktok mp3, chuyển video facebook sang mp3, lấy âm thanh reel mp3',
    heroPill: 'Chuyển đổi FFmpeg · Âm thanh MP3 rõ nét',
    heroTitle: 'Tách Nhạc MP3 Từ Video Mạng Xã Hội',
    heroSubtitle:
      'Dán link <strong>Facebook, TikTok hoặc Instagram</strong> để trích xuất file nhạc <strong>MP3</strong> chất lượng cao trực tiếp trên trình duyệt.',
    breadcrumbName: 'Tách Nhạc MP3',
    priority: '0.9',
  },
  {
    path: '/lam-sach-video-ai',
    platformHint: 'auto',
    title: 'Làm Sạch Video AI & Xóa Watermark — Khử Vân Tay SynthID, Xóa Metadata MP4',
    description:
      'Công cụ làm sạch video AI tạo từ Gemini, Veo, Kling, Sora, Runway trực tuyến miễn phí. Xóa sạch metadata, phá vỡ vân tay số AI SynthID, làm sạch viền giúp video an toàn khi đăng TikTok, Reels, Shorts.',
    keywords:
      'làm sạch video ai, xóa watermark gemini, khử vân tay ai synthid, xóa metadata video, lách bản quyền video ai, clean ai video',
    heroPill: 'Khử vân tay AI SynthID · Xóa Metadata · Chuẩn TikTok/Reels',
    heroTitle: 'Làm Sạch Video AI & Xóa Dấu Vân Tay',
    heroSubtitle:
      'Tải lên video AI (Gemini, Veo, Kling, Sora) để <strong>xóa sạch metadata</strong>, <strong>khử watermark số SynthID</strong> và <strong>cắt viền an toàn</strong> chỉ trong vài giây.',
    breadcrumbName: 'Làm Sạch Video AI',
    priority: '0.9',
  },
];

export function findSeoPage(pathname?: string): SeoLandingPage {
  if (!pathname) return SEO_LANDING_PAGES[0];
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '').toLowerCase();
  return SEO_LANDING_PAGES.find((page) => page.path === normalized) ?? SEO_LANDING_PAGES[0];
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Extracts and sanitizes a Google Search Console verification token from raw token or meta tag. */
export function extractVerificationToken(rawInput?: string): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const metaMatch = trimmed.match(/content=["']([A-Za-z0-9_-]{8,128})["']/i);
  const token = metaMatch?.[1] ?? trimmed;

  return /^[A-Za-z0-9_-]{8,128}$/.test(token) ? token : null;
}

/** Validates a Google Analytics 4 Measurement ID (e.g. G-XXXXXXXXXX). */
export function sanitizeGaMeasurementId(rawInput?: string): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim().toUpperCase();
  return /^G-[A-Z0-9]{4,20}$/.test(trimmed) ? trimmed : null;
}

/** Validates an optional Google HTML verification filename (e.g. google1234abcd.html). */
export function sanitizeVerificationFilename(rawInput?: string): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  return /^google[a-f0-9]{8,64}\.html$/i.test(trimmed) ? trimmed : null;
}

/** Validates an IndexNow verification key (8-128 alphanumeric or hyphen characters). */
export function sanitizeIndexNowKey(rawInput?: string): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  return /^[A-Za-z0-9-]{8,128}$/.test(trimmed) ? trimmed : null;
}

/** Generates sitemap.xml covering the home page and all SEO landing routes. */
export function buildSitemapXml(siteUrl: string, lastmod = new Date().toISOString().slice(0, 10)): string {
  const origin = siteUrl.replace(/\/+$/, '');
  const urls = SEO_LANDING_PAGES.map(
    (page) => `  <url>
    <loc>${origin}${page.path}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${page.priority}</priority>
  </url>`
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/** Builds optional Google Search Console & GA4 head tags from environment variables. */
export function buildSeoHeadExtra(env: {
  googleSiteVerification?: string;
  gaMeasurementId?: string;
}): string {
  const parts: string[] = [];

  const token = extractVerificationToken(env.googleSiteVerification);
  if (token) {
    parts.push(`<meta name="google-site-verification" content="${token}" />`);
  }

  const gaId = sanitizeGaMeasurementId(env.gaMeasurementId);
  if (gaId) {
    parts.push(
      `<script async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script>`,
      `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');</script>`
    );
  }

  return parts.join('\n    ');
}

/** Injects canonical site URL, landing-page metadata, and dynamic SEO tags into HTML. */
export function renderSeoHtml(
  templateHtml: string,
  siteUrl: string,
  env: { googleSiteVerification?: string; gaMeasurementId?: string },
  pathname = '/'
): string {
  const normalizedSiteUrl = siteUrl.replace(/\/+$/, '');
  const page = findSeoPage(pathname);
  const canonicalUrl = page.path === '/' ? `${normalizedSiteUrl}/` : `${normalizedSiteUrl}${page.path}`;
  const headExtra = buildSeoHeadExtra(env);

  return templateHtml
    .replaceAll('{{SITE_URL}}', normalizedSiteUrl)
    .replaceAll('{{CANONICAL_URL}}', canonicalUrl)
    .replaceAll('{{PAGE_TITLE}}', escapeHtmlAttr(page.title))
    .replaceAll('{{PAGE_DESCRIPTION}}', escapeHtmlAttr(page.description))
    .replaceAll('{{PAGE_KEYWORDS}}', escapeHtmlAttr(page.keywords))
    .replaceAll('{{HERO_PILL}}', escapeHtmlText(page.heroPill))
    .replaceAll('{{HERO_TITLE}}', escapeHtmlText(page.heroTitle))
    .replaceAll('{{HERO_SUBTITLE}}', page.heroSubtitle)
    .replaceAll('{{DEFAULT_PLATFORM}}', page.platformHint)
    .replace('{{SEO_HEAD_EXTRA}}', headExtra ? `    ${headExtra}` : '');
}
