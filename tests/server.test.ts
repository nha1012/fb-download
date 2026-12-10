import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/server.js';

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('GET /api/health returns ok status', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; ytDlpAvailable: boolean };
    assert.equal(body.ok, true);
    assert.equal(typeof body.ytDlpAvailable, 'boolean');
  });
});

test('POST /api/extract rejects non-Facebook URLs with 400', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/video' }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'UNSUPPORTED_DOMAIN');
  });
});

test('GET /api/proxy rejects non-FB CDN URLs with 403', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(
      `${baseUrl}/api/proxy?url=${encodeURIComponent('http://127.0.0.1:22/secret')}`
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'FORBIDDEN_MEDIA_HOST');
  });
});

test('GET /api/mux rejects untrusted videoUrl or audioUrl with 403', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(
      `${baseUrl}/api/mux?videoUrl=${encodeURIComponent('http://127.0.0.1:8080/v.mp4')}&audioUrl=${encodeURIComponent('https://video.fdad3-6.fna.fbcdn.net/a.mp4')}`
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'FORBIDDEN_MEDIA_HOST');
  });
});

test('GET /api/audio rejects untrusted URLs with 403', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(
      `${baseUrl}/api/audio?url=${encodeURIComponent('http://127.0.0.1:8080/private.mp4')}`
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'FORBIDDEN_MEDIA_HOST');
  });
});

test('GET /api/h264 rejects untrusted URLs with 403', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(
      `${baseUrl}/api/h264?url=${encodeURIComponent('http://127.0.0.1:8080/private.mp4')}`
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'FORBIDDEN_MEDIA_HOST');
  });
});

test('GET /api/qr generates valid SVG QR codes and rejects invalid URLs', async () => {
  await withServer(async (baseUrl) => {
    const okRes = await fetch(
      `${baseUrl}/api/qr?url=${encodeURIComponent('https://download.nekodrip.com/?url=https://fb.watch/abc')}`
    );
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers.get('content-type') || '', /image\/svg\+xml/);
    const svg = await okRes.text();
    assert.match(svg, /<svg[\s\S]*<\/svg>/);

    const badRes = await fetch(`${baseUrl}/api/qr?url=${encodeURIComponent('javascript:alert(1)')}`);
    assert.equal(badRes.status, 400);
  });
});

test('GET /xoa-watermark-ai redirects to /lam-sach-video-ai', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/xoa-watermark-ai`, { redirect: 'manual' });
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), '/lam-sach-video-ai');
  });
});

test('POST /api/clean-video rejects empty upload and processes valid video', async () => {
  await withServer(async (baseUrl) => {
    // Empty upload
    const emptyRes = await fetch(`${baseUrl}/api/clean-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'video/mp4' },
      body: new Uint8Array(0),
    });
    assert.equal(emptyRes.status, 400);
    const emptyBody = (await emptyRes.json()) as { ok: boolean; error: { code: string } };
    assert.equal(emptyBody.ok, false);
    assert.equal(emptyBody.error.code, 'EMPTY_FILE');

    // Generate tiny 0.5s valid MP4 test buffer using ffmpeg-static
    const { default: ffmpegStatic } = await import('ffmpeg-static');
    const { execSync } = await import('node:child_process');
    const fs = await import('node:fs');
    const tmpInput = `/tmp/test_tiny_in_${Date.now()}.mp4`;
    execSync(
      `${ffmpegStatic} -y -f lavfi -i testsrc=duration=0.5:size=320x240:rate=10 -f lavfi -i sine=frequency=1000:duration=0.5 -c:v libx264 -pix_fmt yuv420p -c:a aac "${tmpInput}" 2>&1`
    );
    const videoBuffer = fs.readFileSync(tmpInput);
    fs.rmSync(tmpInput, { force: true });

    // Clean video
    const cleanRes = await fetch(
      `${baseUrl}/api/clean-video?filename=my-ai-clip.mp4&delogo=1&delogopos=br&crop=0&synthid=1&meta=1&audio=1`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4' },
        body: videoBuffer,
      }
    );
    assert.equal(cleanRes.status, 200);
    assert.equal(cleanRes.headers.get('content-type'), 'video/mp4');
    assert.match(cleanRes.headers.get('content-disposition') || '', /my-ai-clip-clean\.mp4/);
    const outBuf = Buffer.from(await cleanRes.arrayBuffer());
    assert.ok(outBuf.length > 1000);
  });
});
