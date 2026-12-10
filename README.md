# FB & TikTok Downloader

Web app Node.js / TypeScript giúp trích xuất và tải video **Facebook Reel / Watch** và **TikTok** (không logo HD/SD & tách MP3) qua trình duyệt.

## Tính năng
- **Facebook Direct Scraper**: Tự trích xuất link video trực tiếp từ HTML / Relay JSON / OpenGraph / Embed endpoint của Facebook.
- **TikTok Downloader**: Hỗ trợ các dạng link `tiktok.com/@user/video/...`, `vm.tiktok.com/...`, `vt.tiktok.com/...` (lấy bản **HD/SD không logo**, bản gốc và **MP3** qua TikWM API + fallback HTML `__UNIVERSAL_DATA_FOR_REHYDRATION__`).
- **yt-dlp Fallback (tùy chọn)**: Tự động dùng `yt-dlp` nếu có sẵn trên máy cho cả Facebook và TikTok.
- **Media Proxy & Streaming**: Hỗ trợ `Range` request để xem trước video mượt ngay trên web và tải về file `.mp4` / `.mp3` với tên sạch (`Content-Disposition`).
- **Bảo mật SSRF**: Chỉ cho phép URL và redirect tới domain Facebook/TikTok hợp lệ và stream media từ các CDN của Facebook/TikTok.

## Cài đặt & Chạy
```bash
npm install
npm run dev     # Chạy chế độ dev (tsx watch) tại http://localhost:3005
```

Hoặc build production:
```bash
npm run build
npm start
```

Chạy unit & integration test:
```bash
npm test
```

## Biến môi trường SEO (tùy chọn)
- `SITE_URL` — Domain chính thức (ví dụ `https://fb-download-production.up.railway.app` hoặc domain riêng của bạn) dùng cho `canonical`, `sitemap.xml`, `og:url`.
- `GOOGLE_SITE_VERIFICATION` — Mã xác minh Google Search Console (chỉ token hoặc nguyên thẻ `<meta ...>`).
- `GOOGLE_VERIFICATION_FILE` — Tên file xác minh Google HTML (ví dụ `google1234567890abcdef.html`).
- `GA_MEASUREMENT_ID` — Mã đo lường Google Analytics 4 (ví dụ `G-XXXXXXXXXX`).

## API Endpoints
- `GET /api/health` — Kiểm tra trạng thái server và sự sẵn có của `yt-dlp`.
- `POST /api/extract` — Body `{ "url": "<link reel>", "cookie": "...", "preferYtDlp": false }` -> Trả về metadata & danh sách chất lượng HD/SD.
- `GET /api/proxy?url=<cdn_url>&download=1&filename=<name>` — Stream hoặc tải về video/thumbnail từ CDN Facebook.
