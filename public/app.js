const STORAGE_KEY = 'fb_reel_download_history_v1';
const THEME_KEY = 'media_downloader_theme';

const form = document.getElementById('extract-form');
const urlInput = document.getElementById('reel-url');
const cookieInput = document.getElementById('cookie-input');
const preferYtDlpInput = document.getElementById('prefer-ytdlp');
const ytdlpOptionRow = document.getElementById('ytdlp-option-row');
const pasteBtn = document.getElementById('paste-btn');
const clearBtn = document.getElementById('clear-btn');
const submitBtn = document.getElementById('submit-btn');
const ctaIcon = submitBtn.querySelector('.cta-icon');
const btnLabel = submitBtn.querySelector('.btn-label');
const spinner = submitBtn.querySelector('.spinner');
const detectedPlatformPill = document.getElementById('detected-platform-pill');
const errorBanner = document.getElementById('error-banner');
const engineStatusText = document.getElementById('engine-status-text');

const themeToggleBtn = document.getElementById('theme-toggle');
const iconSun = document.getElementById('icon-sun');
const iconMoon = document.getElementById('icon-moon');
const segmentedBtns = document.querySelectorAll('.seg-btn');

const resultSection = document.getElementById('result-section');
const previewVideo = document.getElementById('preview-video');
const previewImage = document.getElementById('preview-image');
const badgePlatform = document.getElementById('badge-platform');
const badgeExtractor = document.getElementById('badge-extractor');
const badgeDuration = document.getElementById('badge-duration');
const videoTitle = document.getElementById('video-title');
const videoAuthor = document.getElementById('video-author');
const copyCaptionBtn = document.getElementById('copy-caption-btn');
const downloadThumbBtn = document.getElementById('download-thumb-btn');
const qrToggleBtn = document.getElementById('qr-toggle-btn');
const qrPanel = document.getElementById('qr-panel');
const qrImage = document.getElementById('qr-image');
const downloadsBlock = document.getElementById('downloads-block');
const qualityList = document.getElementById('quality-list');
const galleryBlock = document.getElementById('gallery-block');
const galleryHeading = document.getElementById('gallery-heading');
const downloadAllImagesBtn = document.getElementById('download-all-images-btn');
const imageGallery = document.getElementById('image-gallery');

const historySection = document.getElementById('history-section');
const historyList = document.getElementById('history-list');
const clearHistoryBtn = document.getElementById('clear-history-btn');

let serverFfmpegAvailable = false;
let currentMedia = null;
let currentSafeBaseName = 'tai-video-nhanh';

const DOWNLOAD_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
const COPY_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;

function trackEvent(eventName, params = {}) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, params);
  }
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  iconSun.classList.toggle('hidden', !isDark);
  iconMoon.classList.toggle('hidden', isDark);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') {
    applyTheme(saved);
    return;
  }
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(prefersDark ? 'dark' : 'light');
}

themeToggleBtn.addEventListener('click', () => {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
});

const PLATFORM_PLACEHOLDERS = {
  auto: 'Dán link Facebook, TikTok hoặc Instagram...',
  facebook: 'https://www.facebook.com/reel/... hoặc https://fb.watch/...',
  tiktok: 'https://www.tiktok.com/@user/video/... hoặc https://vm.tiktok.com/...',
  instagram: 'https://www.instagram.com/reel/... hoặc https://www.instagram.com/p/...',
};

const PLATFORM_META = {
  facebook: {
    label: 'Facebook',
    shortLabel: 'FB',
    badgeClass: 'badge-fb',
    defaultTitle: 'Facebook Reel',
    prefix: 'fb-reel',
  },
  tiktok: {
    label: 'TikTok',
    shortLabel: 'TikTok',
    badgeClass: 'badge-tiktok',
    defaultTitle: 'TikTok Video',
    prefix: 'tiktok',
  },
  instagram: {
    label: 'Instagram',
    shortLabel: 'IG',
    badgeClass: 'badge-ig',
    defaultTitle: 'Instagram Media',
    prefix: 'instagram',
  },
};

function selectPlatformTab(mode) {
  segmentedBtns.forEach((b) => {
    const isActive = (b.dataset.platformHint || 'auto') === mode;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
  });
}

function detectInputPlatformHint(rawValue) {
  const lower = rawValue.trim().toLowerCase();
  if (!lower) return 'auto';
  if (lower.includes('facebook.com') || lower.includes('fb.watch') || lower.includes('fb.com')) {
    return 'facebook';
  }
  if (lower.includes('tiktok.com') || lower.includes('tiktokv.com')) {
    return 'tiktok';
  }
  if (lower.includes('instagram.com') || lower.includes('instagr.am')) {
    return 'instagram';
  }
  return 'auto';
}

function updateDetectedPlatformFeedback(rawValue) {
  const detected = detectInputPlatformHint(rawValue);
  if (detected !== 'auto') {
    selectPlatformTab(detected);
  }
  if (!detectedPlatformPill) return;
  const labels = {
    auto: 'Tự động nhận diện link',
    facebook: 'Đã nhận diện: Facebook',
    tiktok: 'Đã nhận diện: TikTok',
    instagram: 'Đã nhận diện: Instagram',
  };
  detectedPlatformPill.textContent = labels[detected] || labels.auto;
}

segmentedBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.platformHint || 'auto';
    selectPlatformTab(mode);
    urlInput.placeholder = PLATFORM_PLACEHOLDERS[mode] || PLATFORM_PLACEHOLDERS.auto;
    urlInput.focus();
  });
});

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function sanitizeClientFilename(name) {
  return (
    name
      .replace(/[<>:"/\\|?*#\x00-\x1F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 70) || 'tai-video-nhanh'
  );
}

function prefersDirectServerDownload() {
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua));
  const isInAppWebView = /FBAN|FBAV|Instagram|Zalo|Line\/|musical_ly|BytedanceWebview|TikTok/i.test(
    ua
  );
  return isIos || isInAppWebView;
}

function buildMuxUrl(videoUrl, audioUrl, filename = 'fullhd-video') {
  const params = new URLSearchParams({
    videoUrl,
    audioUrl,
    filename,
  });
  return `/api/mux?${params.toString()}`;
}

function buildAudioExtractUrl(mediaUrl, filename = 'audio-mp3') {
  const params = new URLSearchParams({
    url: mediaUrl,
    filename,
  });
  return `/api/audio?${params.toString()}`;
}

function buildH264CompatUrl(mediaUrl, filename = 'fullhd-h264') {
  const params = new URLSearchParams({
    url: mediaUrl,
    filename,
  });
  return `/api/h264?${params.toString()}`;
}

function buildProxyUrl(
  mediaUrl,
  { download = false, filename = 'downloaded-video', kind = 'video', ext = 'mp4' } = {}
) {
  const params = new URLSearchParams({
    url: mediaUrl,
    kind,
    ext,
  });
  if (download) {
    params.set('download', '1');
    params.set('filename', filename);
  }
  return `/api/proxy?${params.toString()}`;
}

function triggerBlobDownload(blobUrl, filename) {
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Downloads directly from CDN in the browser (0% server bandwidth).
 * Falls back transparently to `/api/proxy` if the CDN edge blocks CORS.
 */
async function downloadDirectFromCdn(buttonEl, quality, fullFilename, fallbackProxyUrl) {
  if (prefersDirectServerDownload()) {
    window.location.assign(fallbackProxyUrl);
    return;
  }

  const originalHtml = buttonEl.innerHTML;
  buttonEl.disabled = true;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25_000);

  try {
    const labelSpan = buttonEl.querySelector('span');
    if (labelSpan) labelSpan.textContent = 'Đang tải...';

    const response = await fetch(quality.url, { signal: controller.signal });
    if (!response.ok || !response.body) {
      throw new Error(`CDN HTTP ${response.status}`);
    }

    const total = Number(response.headers.get('content-length')) || 0;
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      if (total > 0 && labelSpan) {
        const pct = Math.min(99, Math.round((loaded / total) * 100));
        labelSpan.textContent = `Đang tải ${pct}%`;
      }
    }

    const blob = new Blob(chunks, { type: quality.mimeType || 'video/mp4' });
    const blobUrl = URL.createObjectURL(blob);
    triggerBlobDownload(blobUrl, fullFilename);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

    if (labelSpan) labelSpan.textContent = 'Đã tải!';
    setTimeout(() => {
      buttonEl.innerHTML = originalHtml;
      buttonEl.disabled = false;
    }, 1500);
  } catch {
    // Fallback to server proxy when direct browser fetch fails or stalls
    buttonEl.innerHTML = originalHtml;
    buttonEl.disabled = false;
    window.location.assign(fallbackProxyUrl);
  } finally {
    clearTimeout(timeoutId);
  }
}

function setLoading(loading) {
  submitBtn.disabled = loading;
  btnLabel.textContent = loading ? 'Đang xử lý...' : 'Lấy video';
  if (ctaIcon) ctaIcon.classList.toggle('hidden', loading);
  spinner.classList.toggle('hidden', !loading);
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.classList.add('hidden');
}

function toggleClearButton() {
  clearBtn.classList.toggle('hidden', !urlInput.value.trim());
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistoryItem(item) {
  const items = loadHistory().filter((x) => x.sourceUrl !== item.sourceUrl);
  items.unshift(item);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 6)));
  renderHistory();
}

function renderHistory() {
  const items = loadHistory();
  historyList.innerHTML = '';

  if (items.length === 0) {
    historySection.classList.add('hidden');
    return;
  }

  historySection.classList.remove('hidden');
  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'history-item';

    const left = document.createElement('div');
    left.className = 'history-left';

    const platBadge = document.createElement('span');
    const pMeta = PLATFORM_META[item.platform] || PLATFORM_META.facebook;
    platBadge.className = `badge ${pMeta.badgeClass}`;
    platBadge.textContent = pMeta.shortLabel;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'history-title';
    titleSpan.textContent = item.title || item.sourceUrl;

    left.append(platBadge, titleSpan);

    const subSpan = document.createElement('span');
    subSpan.className = 'history-action';
    subSpan.textContent = 'Tải lại';

    li.append(left, subSpan);
    li.addEventListener('click', () => {
      urlInput.value = item.sourceUrl;
      toggleClearButton();
      extractUrl(item.sourceUrl);
    });
    historyList.appendChild(li);
  }
}

function renderImageGallery(images, safeBaseName) {
  imageGallery.innerHTML = '';
  if (!Array.isArray(images) || images.length === 0) {
    galleryBlock.classList.add('hidden');
    downloadAllImagesBtn.classList.add('hidden');
    return;
  }

  galleryBlock.classList.remove('hidden');
  galleryHeading.textContent = `Bộ ảnh trong bài (${images.length})`;
  downloadAllImagesBtn.classList.toggle('hidden', images.length <= 1);

  images.forEach((img, index) => {
    const card = document.createElement('div');
    card.className = 'gallery-card';

    const thumb = document.createElement('img');
    thumb.className = 'gallery-thumb';
    thumb.alt = `Ảnh ${index + 1}`;
    thumb.loading = 'lazy';
    const proxyImgUrl = buildProxyUrl(img.url, { kind: 'image', ext: 'jpg' });
    thumb.onerror = () => {
      thumb.onerror = null;
      thumb.src = proxyImgUrl;
    };
    thumb.src = img.url;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline btn-sm';
    btn.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Ảnh #${index + 1}</span>`;
    btn.addEventListener('click', () => {
      const filename = `${safeBaseName}-anh-${index + 1}`;
      const fallbackUrl = buildProxyUrl(img.url, {
        download: true,
        filename,
        kind: 'image',
        ext: 'jpg',
      });
      downloadDirectFromCdn(
        btn,
        { url: img.url, mimeType: 'image/jpeg' },
        `${filename}.jpg`,
        fallbackUrl
      );
    });

    card.append(thumb, btn);
    imageGallery.appendChild(card);
  });
}

function appendAudioExtractionRow(media, safeBaseName) {
  const alreadyHasMp3 = media.qualities.some(
    (q) => q.label === 'MP3' || q.ext === 'mp3' || q.mimeType === 'audio/mpeg'
  );
  if (!serverFfmpegAvailable || alreadyHasMp3 || media.qualities.length === 0) {
    return;
  }

  // Prefer DASH audio-only stream (tiny), else lowest-bitrate progressive video with audio
  const dashAudio = media.qualities.find((q) => Boolean(q.audioUrl));
  const lowestProgressive = [...media.qualities]
    .reverse()
    .find((q) => !q.audioUrl && q.hasAudio);
  const sourceAudioUrl = dashAudio?.audioUrl || lowestProgressive?.url;
  if (!sourceAudioUrl) return;

  const row = document.createElement('div');
  row.className = 'quality-item';

  const meta = document.createElement('div');
  meta.className = 'quality-meta';

  const tag = document.createElement('span');
  tag.className = 'quality-tag mp3';
  tag.textContent = 'MP3';

  const desc = document.createElement('span');
  desc.className = 'quality-desc';
  desc.textContent = 'Tách nhạc MP3 từ video (FFmpeg)';
  meta.append(tag, desc);

  const actions = document.createElement('div');
  actions.className = 'quality-actions';

  const audioLink = document.createElement('a');
  audioLink.className = 'btn btn-outline btn-sm';
  audioLink.href = buildAudioExtractUrl(sourceAudioUrl, `${safeBaseName}-audio`);
  audioLink.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Tải MP3</span>`;
  actions.append(audioLink);

  row.append(meta, actions);
  qualityList.appendChild(row);
}

function renderResult(media) {
  currentMedia = media;
  resultSection.classList.remove('hidden');
  qrPanel.classList.add('hidden');
  qrImage.removeAttribute('src');

  const pMeta = PLATFORM_META[media.platform] || PLATFORM_META.facebook;
  badgePlatform.textContent = pMeta.label;
  badgePlatform.className = `badge ${pMeta.badgeClass}`;

  videoTitle.textContent = media.title || pMeta.defaultTitle;
  if (media.author) {
    videoAuthor.textContent = media.author;
    videoAuthor.classList.remove('hidden');
  } else {
    videoAuthor.classList.add('hidden');
  }

  downloadThumbBtn.classList.toggle('hidden', !media.thumbnail);

  const extractorNames = {
    'yt-dlp': 'yt-dlp',
    tikwm: 'TikWM',
    direct: 'Direct',
  };
  badgeExtractor.textContent = extractorNames[media.extractorUsed] || 'Direct';

  const durationText = formatDuration(media.durationSeconds);
  if (durationText) {
    badgeDuration.textContent = durationText;
    badgeDuration.classList.remove('hidden');
  } else {
    badgeDuration.classList.add('hidden');
  }

  // Show video preview when a playable video exists; on TikTok prefer H.264 (SD/HD) over HEVC Full HD so browsers render video instead of audio-only
  const nonAudioVideos = media.qualities.filter(
    (q) => !q.audioUrl && q.ext !== 'mp3' && q.mimeType !== 'audio/mpeg'
  );
  const previewVideoStream =
    (media.platform === 'tiktok'
      ? nonAudioVideos.find((q) => q.label === 'SD' || q.label === 'HD')
      : undefined) || nonAudioVideos[0];
  const photoPreviewUrl = media.images?.[0]?.url || media.thumbnail;

  if (previewVideoStream) {
    previewImage.classList.add('hidden');
    previewImage.removeAttribute('src');
    previewVideo.classList.remove('hidden');

    const proxyPreviewUrl = buildProxyUrl(previewVideoStream.url, {
      kind: 'video',
      ext: 'mp4',
    });
    previewVideo.onerror = () => {
      previewVideo.onerror = null;
      previewVideo.src = proxyPreviewUrl;
    };
    previewVideo.src = previewVideoStream.url;
  } else if (photoPreviewUrl) {
    previewVideo.onerror = null;
    previewVideo.removeAttribute('src');
    previewVideo.classList.add('hidden');

    previewImage.classList.remove('hidden');
    const proxyPhotoUrl = buildProxyUrl(photoPreviewUrl, { kind: 'image', ext: 'jpg' });
    previewImage.onerror = () => {
      previewImage.onerror = null;
      previewImage.src = proxyPhotoUrl;
    };
    previewImage.src = photoPreviewUrl;
  } else {
    previewVideo.onerror = null;
    previewVideo.removeAttribute('src');
    previewVideo.classList.remove('hidden');
    previewImage.classList.add('hidden');
    previewImage.removeAttribute('src');
  }

  if (media.thumbnail) {
    previewVideo.poster = buildProxyUrl(media.thumbnail, { kind: 'image', ext: 'jpg' });
  } else {
    previewVideo.removeAttribute('poster');
  }

  qualityList.innerHTML = '';
  const safeBaseName = sanitizeClientFilename(
    media.title || `${pMeta.prefix}-${media.id || Date.now()}`
  );
  currentSafeBaseName = safeBaseName;

  media.qualities.forEach((q) => {
    const row = document.createElement('div');
    row.className = 'quality-item';

    const meta = document.createElement('div');
    meta.className = 'quality-meta';

    const tag = document.createElement('span');
    const tagVariant =
      q.label === 'Full HD'
        ? 'fhd'
        : q.label === 'HD'
          ? 'hd'
          : q.label === 'MP3'
            ? 'mp3'
            : q.label === 'Watermark'
              ? 'wm'
              : '';
    tag.className = `quality-tag ${tagVariant}`.trim();
    tag.textContent = q.label;

    const desc = document.createElement('span');
    desc.className = 'quality-desc';
    const sizeText = formatBytes(q.sizeBytes);
    const baseDesc = q.note
      ? q.resolution
        ? `${q.note} (${q.resolution})`
        : q.note
      : q.resolution
        ? `MP4 · ${q.resolution}`
        : 'MP4 Video + Audio';
    desc.textContent = sizeText ? `${baseDesc} · ${sizeText}` : baseDesc;

    meta.append(tag, desc);

    const actions = document.createElement('div');
    actions.className = 'quality-actions';

    const isAudio = q.ext === 'mp3' || q.mimeType === 'audio/mpeg';
    const fileExt = isAudio ? 'mp3' : 'mp4';
    const fileLabel = q.label.toLowerCase().replace(/\s+/g, '-');
    const baseFilename = `${safeBaseName}-${fileLabel}`;

    if (q.audioUrl) {
      // Server-side FFmpeg muxing for Facebook 1080p DASH streams
      const muxLink = document.createElement('a');
      muxLink.className = 'btn btn-primary btn-sm';
      muxLink.href = buildMuxUrl(q.url, q.audioUrl, baseFilename);
      muxLink.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Tải xuống</span>`;
      muxLink.addEventListener('click', () => {
        trackEvent('download_click', {
          platform: media.platform,
          quality_label: q.label,
          type: 'mux_1080p',
        });
      });
      actions.append(muxLink);
    } else {
      // Direct CDN browser download with automatic /api/proxy fallback
      const fallbackProxyUrl = buildProxyUrl(q.url, {
        download: true,
        filename: baseFilename,
        kind: isAudio ? 'audio' : 'video',
        ext: fileExt,
      });

      const downloadBtn = document.createElement('button');
      downloadBtn.type = 'button';
      downloadBtn.className = 'btn btn-primary btn-sm';
      downloadBtn.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Tải xuống</span>`;
      downloadBtn.addEventListener('click', () => {
        trackEvent('download_click', {
          platform: media.platform,
          quality_label: q.label,
          type: isAudio ? 'audio' : 'video',
        });
        downloadDirectFromCdn(downloadBtn, q, `${baseFilename}.${fileExt}`, fallbackProxyUrl);
      });
      actions.append(downloadBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-outline btn-sm btn-icon';
    copyBtn.title = 'Copy link trực tiếp';
    copyBtn.setAttribute('aria-label', 'Copy link trực tiếp');
    copyBtn.innerHTML = COPY_ICON_SVG;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(q.url);
        copyBtn.title = 'Đã copy!';
        copyBtn.textContent = '✓';
        setTimeout(() => {
          copyBtn.title = 'Copy link trực tiếp';
          copyBtn.innerHTML = COPY_ICON_SVG;
        }, 1600);
      } catch {
        showError('Không thể copy vào clipboard.');
      }
    });

    actions.append(copyBtn);
    row.append(meta, actions);
    qualityList.appendChild(row);

    // TikTok 1080p streams are often HEVC (hvc1) which play audio-only on Windows/Chrome without HEVC codec
    if (
      media.platform === 'tiktok' &&
      q.label === 'Full HD' &&
      serverFfmpegAvailable &&
      (!q.sizeBytes || q.sizeBytes <= 50 * 1024 * 1024)
    ) {
      const compatRow = document.createElement('div');
      compatRow.className = 'quality-item';

      const compatMeta = document.createElement('div');
      compatMeta.className = 'quality-meta';

      const compatTag = document.createElement('span');
      compatTag.className = 'quality-tag hd';
      compatTag.textContent = '1080p H.264';

      const compatDesc = document.createElement('span');
      compatDesc.className = 'quality-desc';
      compatDesc.textContent = 'Full HD không logo (H.264 · Tương thích Windows/Chrome/CapCut)';
      compatMeta.append(compatTag, compatDesc);

      const compatActions = document.createElement('div');
      compatActions.className = 'quality-actions';

      const compatLink = document.createElement('a');
      compatLink.className = 'btn btn-outline btn-sm';
      compatLink.href = buildH264CompatUrl(q.url, `${safeBaseName}-fullhd-h264`);
      compatLink.innerHTML = `${DOWNLOAD_ICON_SVG}<span>Tải MP4 H.264</span>`;
      compatLink.addEventListener('click', () => {
        trackEvent('download_click', {
          platform: media.platform,
          quality_label: 'Full HD H.264',
          type: 'transcode_h264',
        });
      });
      compatActions.append(compatLink);

      compatRow.append(compatMeta, compatActions);
      qualityList.appendChild(compatRow);
    }
  });

  appendAudioExtractionRow(media, safeBaseName);
  downloadsBlock.classList.toggle('hidden', qualityList.children.length === 0);
  renderImageGallery(media.images, safeBaseName);
}

async function extractUrl(rawUrl) {
  clearError();
  setLoading(true);
  trackEvent('extract_start', { platform: detectInputPlatformHint(rawUrl) });

  try {
    const response = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: rawUrl,
        cookie: cookieInput.value.trim() || undefined,
        preferYtDlp: preferYtDlpInput.checked,
      }),
    });

    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload?.error?.message || 'Không thể trích xuất video.');
    }

    trackEvent('extract_success', {
      platform: payload.data.platform,
      extractor: payload.data.extractor,
      has_images: Array.isArray(payload.data.images) && payload.data.images.length > 0,
    });
    renderResult(payload.data);
    saveHistoryItem({
      sourceUrl: payload.data.sourceUrl,
      title: payload.data.title,
      platform: payload.data.platform,
    });
  } catch (err) {
    resultSection.classList.add('hidden');
    const message = err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
    trackEvent('extract_error', {
      platform: detectInputPlatformHint(rawUrl),
      message: message.slice(0, 80),
    });
    showError(message);
  } finally {
    setLoading(false);
  }
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    serverFfmpegAvailable = Boolean(data.ffmpegAvailable);
    if (data.ytDlpAvailable) {
      engineStatusText.textContent = 'Hoạt động · yt-dlp';
      ytdlpOptionRow.classList.remove('hidden');
    } else {
      engineStatusText.textContent = 'Hoạt động';
    }
  } catch {
    engineStatusText.textContent = 'Ngoại tuyến';
  }
}

copyCaptionBtn.addEventListener('click', async () => {
  if (!currentMedia?.title) return;
  try {
    await navigator.clipboard.writeText(currentMedia.title);
    trackEvent('copy_caption', { platform: currentMedia.platform });
    const label = copyCaptionBtn.querySelector('span');
    if (label) {
      label.textContent = 'Đã copy!';
      setTimeout(() => {
        label.textContent = 'Copy caption';
      }, 1500);
    }
  } catch {
    showError('Không thể copy caption vào clipboard.');
  }
});

downloadThumbBtn.addEventListener('click', () => {
  if (!currentMedia?.thumbnail) return;
  const filename = `${currentSafeBaseName}-cover`;
  const fallbackUrl = buildProxyUrl(currentMedia.thumbnail, {
    download: true,
    filename,
    kind: 'image',
    ext: 'jpg',
  });
  downloadDirectFromCdn(
    downloadThumbBtn,
    { url: currentMedia.thumbnail, mimeType: 'image/jpeg' },
    `${filename}.jpg`,
    fallbackUrl
  );
});

qrToggleBtn.addEventListener('click', () => {
  if (!currentMedia?.sourceUrl) return;
  const willShow = qrPanel.classList.contains('hidden');
  if (willShow) {
    const shareUrl = `${window.location.origin}/?url=${encodeURIComponent(currentMedia.sourceUrl)}`;
    qrImage.src = `/api/qr?url=${encodeURIComponent(shareUrl)}`;
    trackEvent('qr_open', { platform: currentMedia.platform });
  }
  qrPanel.classList.toggle('hidden', !willShow);
});

downloadAllImagesBtn.addEventListener('click', async () => {
  const images = currentMedia?.images;
  if (!Array.isArray(images) || images.length === 0) return;

  const originalText = downloadAllImagesBtn.textContent;
  downloadAllImagesBtn.disabled = true;

  for (let i = 0; i < images.length; i += 1) {
    downloadAllImagesBtn.textContent = `Đang tải ${i + 1}/${images.length}...`;
    const filename = `${currentSafeBaseName}-anh-${i + 1}`;
    const fallbackUrl = buildProxyUrl(images[i].url, {
      download: true,
      filename,
      kind: 'image',
      ext: 'jpg',
    });
    const dummyBtn = document.createElement('button');
    await downloadDirectFromCdn(
      dummyBtn,
      { url: images[i].url, mimeType: 'image/jpeg' },
      `${filename}.jpg`,
      fallbackUrl
    );
    await new Promise((r) => setTimeout(r, 350));
  }

  downloadAllImagesBtn.textContent = originalText;
  downloadAllImagesBtn.disabled = false;
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = urlInput.value.trim();
  if (!value) {
    showError('Vui lòng nhập link Facebook, TikTok hoặc Instagram.');
    return;
  }
  extractUrl(value);
});

urlInput.addEventListener('input', () => {
  toggleClearButton();
  updateDetectedPlatformFeedback(urlInput.value);
});

clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  toggleClearButton();
  updateDetectedPlatformFeedback('');
  selectPlatformTab('auto');
  clearError();
  urlInput.focus();
});

pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      toggleClearButton();
      updateDetectedPlatformFeedback(urlInput.value);
      urlInput.focus();
    }
  } catch {
    showError('Trình duyệt không cấp quyền đọc Clipboard. Vui lòng dán thủ công (Ctrl+V).');
  }
});

clearHistoryBtn.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  renderHistory();
});

const shareNativeBtn = document.getElementById('share-native-btn');
const shareCopyBtn = document.getElementById('share-copy-btn');
const shareFbLink = document.getElementById('share-fb-link');
const shareTgLink = document.getElementById('share-tg-link');

shareNativeBtn?.addEventListener('click', async () => {
  const shareData = {
    title: 'Tải Video Nhanh — Facebook Reel, TikTok Không Logo & Instagram',
    text: 'Công cụ tải video Facebook, TikTok không logo & tách nhạc MP3 miễn phí:',
    url: `${window.location.origin}/`,
  };
  trackEvent('share_click', { channel: 'native' });
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      return;
    } catch {
      // User dismissed or unsupported context -> fall back to clipboard copy
    }
  }
  shareCopyBtn?.click();
});

shareCopyBtn?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/`);
    trackEvent('share_click', { channel: 'copy_link' });
    const orig = shareCopyBtn.textContent;
    shareCopyBtn.textContent = 'Đã copy link!';
    setTimeout(() => {
      shareCopyBtn.textContent = orig;
    }, 1800);
  } catch {
    showError('Không thể copy link vào clipboard.');
  }
});

shareFbLink?.addEventListener('click', () => trackEvent('share_click', { channel: 'facebook' }));
shareTgLink?.addEventListener('click', () => trackEvent('share_click', { channel: 'telegram' }));

/* --- AI Video Cleaner Controller --- */
const cleanerDropzone = document.getElementById('cleaner-dropzone');
const cleanerFileInput = document.getElementById('cleaner-file-input');
const cleanerConfigPanel = document.getElementById('cleaner-config-panel');
const cleanerFileName = document.getElementById('cleaner-file-name');
const cleanerFileSize = document.getElementById('cleaner-file-size');
const cleanerCancelFileBtn = document.getElementById('cleaner-cancel-file-btn');
const cleanOptDelogo = document.getElementById('clean-opt-delogo');
const cleanOptDelogoPos = document.getElementById('clean-opt-delogopos');
const cleanOptSynthid = document.getElementById('clean-opt-synthid');
const cleanOptMeta = document.getElementById('clean-opt-meta');
const cleanOptCrop = document.getElementById('clean-opt-crop');
const cleanOptAudio = document.getElementById('clean-opt-audio');
const startCleanBtn = document.getElementById('start-clean-btn');
const cleanerProgressPanel = document.getElementById('cleaner-progress-panel');
const cleanerProgressFill = document.getElementById('cleaner-progress-fill');
const cleanerStatusText = document.getElementById('cleaner-status-text');
const cleanerProgressPercent = document.getElementById('cleaner-progress-percent');
const cleanerError = document.getElementById('cleaner-error');
const cleanerResultPanel = document.getElementById('cleaner-result-panel');
const cleanerPreviewVideo = document.getElementById('cleaner-preview-video');
const cleanerResultTitle = document.getElementById('cleaner-result-title');
const cleanerResultSize = document.getElementById('cleaner-result-size');
const cleanerDownloadBtn = document.getElementById('cleaner-download-btn');
const cleanAnotherBtn = document.getElementById('clean-another-btn');

let selectedCleanerFile = null;
let cleanedBlobUrl = null;

function resetCleanerUI() {
  selectedCleanerFile = null;
  if (cleanedBlobUrl) {
    URL.revokeObjectURL(cleanedBlobUrl);
    cleanedBlobUrl = null;
  }
  cleanerFileInput.value = '';
  cleanerDropzone?.classList.remove('hidden');
  cleanerConfigPanel?.classList.add('hidden');
  cleanerProgressPanel?.classList.add('hidden');
  cleanerResultPanel?.classList.add('hidden');
  cleanerError?.classList.add('hidden');
  cleanerPreviewVideo?.removeAttribute('src');
}

function handleCleanerFileSelect(file) {
  if (!file) return;
  if (file.size > 60 * 1024 * 1024) {
    cleanerError.textContent = 'Dung lượng file vượt quá giới hạn 60 MB. Vui lòng chọn video nhẹ hơn.';
    cleanerError.classList.remove('hidden');
    return;
  }
  cleanerError?.classList.add('hidden');
  selectedCleanerFile = file;
  cleanerFileName.textContent = file.name;
  cleanerFileSize.textContent = formatBytes(file.size);
  cleanerDropzone?.classList.add('hidden');
  cleanerConfigPanel?.classList.remove('hidden');
  cleanerResultPanel?.classList.add('hidden');
}

cleanerFileInput?.addEventListener('click', (e) => e.stopPropagation());

cleanerDropzone?.addEventListener('click', (e) => {
  if (e.target === cleanerFileInput) return;
  cleanerFileInput?.click();
});

cleanerDropzone?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    cleanerFileInput?.click();
  }
});

cleanerDropzone?.addEventListener('dragover', (e) => {
  e.preventDefault();
  cleanerDropzone.classList.add('drag-over');
});

cleanerDropzone?.addEventListener('dragleave', () => {
  cleanerDropzone.classList.remove('drag-over');
});

cleanerDropzone?.addEventListener('drop', (e) => {
  e.preventDefault();
  cleanerDropzone.classList.remove('drag-over');
  const files = e.dataTransfer?.files;
  if (files && files.length > 0) {
    handleCleanerFileSelect(files[0]);
  }
});

cleanerFileInput?.addEventListener('change', () => {
  const files = cleanerFileInput.files;
  if (files && files.length > 0) {
    handleCleanerFileSelect(files[0]);
  }
});

cleanerCancelFileBtn?.addEventListener('click', resetCleanerUI);
cleanAnotherBtn?.addEventListener('click', resetCleanerUI);

startCleanBtn?.addEventListener('click', () => {
  if (!selectedCleanerFile) return;

  cleanerConfigPanel.classList.add('hidden');
  cleanerProgressPanel.classList.remove('hidden');
  cleanerError.classList.add('hidden');
  cleanerProgressFill.style.width = '0%';
  cleanerProgressPercent.textContent = '0%';
  cleanerStatusText.textContent = 'Đang tải video lên máy chủ...';
  trackEvent('clean_video_start', { size_mb: Math.round(selectedCleanerFile.size / (1024 * 1024)) });

  const params = new URLSearchParams({
    filename: selectedCleanerFile.name,
    delogo: cleanOptDelogo?.checked ? '1' : '0',
    delogopos: cleanOptDelogoPos?.value || 'br',
    crop: cleanOptCrop?.checked ? '1' : '0',
    synthid: cleanOptSynthid?.checked ? '1' : '0',
    meta: cleanOptMeta?.checked ? '1' : '0',
    audio: cleanOptAudio?.checked ? '1' : '0',
  });

  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/clean-video?${params.toString()}`);
  xhr.setRequestHeader('Content-Type', selectedCleanerFile.type || 'video/mp4');
  xhr.setRequestHeader('X-Filename', encodeURIComponent(selectedCleanerFile.name));
  xhr.responseType = 'blob';

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.min(95, Math.round((e.loaded / e.total) * 95));
      cleanerProgressFill.style.width = `${pct}%`;
      cleanerProgressPercent.textContent = `${pct}%`;
      if (pct >= 90) {
        cleanerStatusText.textContent = 'FFmpeg đang khử vân tay SynthID & làm sạch metadata...';
      }
    }
  };

  xhr.onload = () => {
    if (xhr.status === 200 && xhr.response) {
      cleanerProgressFill.style.width = '100%';
      cleanerProgressPercent.textContent = '100%';
      cleanerStatusText.textContent = 'Đã hoàn tất!';

      setTimeout(() => {
        cleanerProgressPanel.classList.add('hidden');
        cleanerResultPanel.classList.remove('hidden');

        if (cleanedBlobUrl) URL.revokeObjectURL(cleanedBlobUrl);
        cleanedBlobUrl = URL.createObjectURL(xhr.response);

        const cleanName = selectedCleanerFile.name.replace(/\.[^/.]+$/, '') + '-clean.mp4';
        cleanerPreviewVideo.src = cleanedBlobUrl;
        cleanerResultTitle.textContent = cleanName;
        cleanerResultSize.textContent = `Dung lượng: ${formatBytes(xhr.response.size)}`;
        cleanerDownloadBtn.href = cleanedBlobUrl;
        cleanerDownloadBtn.download = cleanName;
        cleanerDownloadBtn.onclick = () => {
          trackEvent('clean_video_download', { filename: cleanName });
        };
        trackEvent('clean_video_success');
      }, 500);
    } else {
      cleanerProgressPanel.classList.add('hidden');
      cleanerConfigPanel.classList.remove('hidden');
      let errMsg = 'Đã xảy ra lỗi khi làm sạch video. Vui lòng thử lại.';
      try {
        const text = new Response(xhr.response).text();
        text.then((t) => {
          const parsed = JSON.parse(t);
          if (parsed?.error?.message) errMsg = parsed.error.message;
          cleanerError.textContent = errMsg;
          cleanerError.classList.remove('hidden');
        }).catch(() => {
          cleanerError.textContent = errMsg;
          cleanerError.classList.remove('hidden');
        });
      } catch {
        cleanerError.textContent = errMsg;
        cleanerError.classList.remove('hidden');
      }
      trackEvent('clean_video_error', { status: xhr.status });
    }
  };

  xhr.onerror = () => {
    cleanerProgressPanel.classList.add('hidden');
    cleanerConfigPanel.classList.remove('hidden');
    cleanerError.textContent = 'Lỗi kết nối khi gửi video tới máy chủ. Vui lòng kiểm tra mạng và thử lại.';
    cleanerError.classList.remove('hidden');
    trackEvent('clean_video_network_error');
  };

  xhr.send(selectedCleanerFile);
});

initTheme();
const defaultPlatform = document.body.dataset.defaultPlatform || 'auto';
if (PLATFORM_PLACEHOLDERS[defaultPlatform]) {
  selectPlatformTab(defaultPlatform);
  urlInput.placeholder = PLATFORM_PLACEHOLDERS[defaultPlatform];
}

if (window.location.pathname === '/lam-sach-video-ai' || window.location.pathname === '/xoa-watermark-ai') {
  setTimeout(() => {
    document.getElementById('ai-cleaner-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 100);
}

checkHealth().then(() => {
  const prefilled = new URLSearchParams(window.location.search).get('url');
  if (prefilled && prefilled.trim()) {
    urlInput.value = prefilled.trim();
    toggleClearButton();
    updateDetectedPlatformFeedback(prefilled.trim());
    extractUrl(prefilled.trim());
  }
});
renderHistory();
