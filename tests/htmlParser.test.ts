import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFacebookHtml } from '../src/extractors/htmlParser.js';

test('parseFacebookHtml extracts HD, SD, author, duration, and thumbnail from Relay JSON', () => {
  const sampleHtml = `
    <html>
      <head>
        <meta property="og:title" content="Test Reel Title | Facebook" />
        <meta property="og:image" content="https://scontent.fhan2-1.fna.fbcdn.net/v/thumb.jpg?oh=1&amp;oe=2" />
      </head>
      <body>
        <script>
          {"ownerName":"Creator Page","playable_duration_in_ms":18400,"browser_native_hd_url":"https:\\/\\/video.fhan2-1.fna.fbcdn.net\\/o1\\/v\\/t2\\/f2\\/m69\\/hd_video.mp4?efg=abc\\u0026_nc_ht=video.fhan2-1.fna.fbcdn.net","browser_native_sd_url":"https:\\/\\/video.fhan2-1.fna.fbcdn.net\\/o1\\/v\\/t2\\/f2\\/m69\\/sd_video.mp4?efg=def"}
        </script>
      </body>
    </html>
  `;

  const parsed = parseFacebookHtml(sampleHtml);
  assert.equal(parsed.title, 'Test Reel Title');
  assert.equal(parsed.author, 'Creator Page');
  assert.equal(parsed.durationSeconds, 18);
  assert.equal(
    parsed.thumbnail,
    'https://scontent.fhan2-1.fna.fbcdn.net/v/thumb.jpg?oh=1&oe=2'
  );
  assert.equal(parsed.qualities.length, 2);
  assert.equal(parsed.qualities[0].label, 'HD');
  assert.equal(
    parsed.qualities[0].url,
    'https://video.fhan2-1.fna.fbcdn.net/o1/v/t2/f2/m69/hd_video.mp4?efg=abc&_nc_ht=video.fhan2-1.fna.fbcdn.net'
  );
  assert.equal(parsed.qualities[1].label, 'SD');
  assert.equal(
    parsed.qualities[1].url,
    'https://video.fhan2-1.fna.fbcdn.net/o1/v/t2/f2/m69/sd_video.mp4?efg=def'
  );
});

test('parseFacebookHtml falls back to og:video meta tag and detects login hint', () => {
  const htmlWithOg = `
    <html>
      <head>
        <meta property="og:video:secure_url" content="https://video.fsgn5-1.fna.fbcdn.net/v/clip.mp4?a=1&amp;b=2" />
      </head>
      <body><form id="login_form"></form></body>
    </html>
  `;

  const parsed = parseFacebookHtml(htmlWithOg);
  assert.equal(parsed.qualities.length, 1);
  assert.equal(parsed.qualities[0].label, 'SD');
  assert.equal(parsed.qualities[0].url, 'https://video.fsgn5-1.fna.fbcdn.net/v/clip.mp4?a=1&b=2');
  assert.equal(parsed.requiresLoginHint, true);
});

test('parseFacebookHtml ignores non-FB CDN URLs injected into video fields', () => {
  const maliciousHtml = `
    <script>
      {"browser_native_hd_url":"http://127.0.0.1:8080/internal.mp4","playable_url":"https://evil.example/video.mp4"}
    </script>
  `;
  const parsed = parseFacebookHtml(maliciousHtml);
  assert.equal(parsed.qualities.length, 0);
});

test('parseFacebookHtml extracts Full HD 1080p DASH video + audio pair', () => {
  const dashXml = `<?xml version="1.0"?><MPD><Period><AdaptationSet><Representation mimeType="video/mp4" width="1080" height="1440" bandwidth="1500000" FBQualityLabel="1080p"><BaseURL>https://video.fdad3-6.fna.fbcdn.net/v/1080.mp4?a=1&amp;b=2</BaseURL></Representation></AdaptationSet><AdaptationSet><Representation mimeType="audio/mp4" bandwidth="69000"><BaseURL>https://video.fdad3-6.fna.fbcdn.net/v/audio.mp4?a=1&amp;b=2</BaseURL></Representation></AdaptationSet></Period></MPD>`;
  const html = `<script>{"dash_manifest_xml_string":${JSON.stringify(dashXml)},"browser_native_hd_url":"https:\\/\\/video.fdad3-6.fna.fbcdn.net\\/v\\/720.mp4"}</script>`;

  const parsed = parseFacebookHtml(html);
  assert.equal(parsed.qualities.length, 2);
  assert.equal(parsed.qualities[0].label, 'Full HD');
  assert.equal(parsed.qualities[0].resolution, '1080x1440');
  assert.equal(parsed.qualities[0].url, 'https://video.fdad3-6.fna.fbcdn.net/v/1080.mp4?a=1&b=2');
  assert.equal(parsed.qualities[0].audioUrl, 'https://video.fdad3-6.fna.fbcdn.net/v/audio.mp4?a=1&b=2');
  assert.equal(parsed.qualities[1].label, 'HD');
});
