import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseInstagramEmbedHtml,
  parseInstagramGraphqlPayload,
  parseInstagramMetaHtml,
} from '../src/extractors/instagramParser.js';

test('parseInstagramGraphqlPayload extracts Reel HD/SD video versions and caption', () => {
  const payload = {
    data: {
      xdt_shortcode_media: {
        id: '123456',
        shortcode: 'C8reelXYZ',
        __typename: 'XDTGraphVideo',
        is_video: true,
        video_duration: 18.4,
        user: { username: 'creator_vn', full_name: 'Creator VN' },
        caption: { text: 'Test IG Reel #reels' },
        image_versions2: {
          candidates: [
            { url: 'https://scontent.cdninstagram.com/v/cover.jpg', width: 1080, height: 1920 },
          ],
        },
        video_versions: [
          { url: 'https://scontent.cdninstagram.com/v/1080.mp4', width: 1080, height: 1920 },
          { url: 'https://scontent.cdninstagram.com/v/720.mp4', width: 720, height: 1280 },
        ],
      },
    },
  };

  const media = parseInstagramGraphqlPayload(payload, 'https://www.instagram.com/reel/C8reelXYZ/');
  assert.ok(media);
  assert.equal(media.platform, 'instagram');
  assert.equal(media.author, 'Creator VN (@creator_vn)');
  assert.equal(media.durationSeconds, 18);
  assert.equal(media.qualities.length, 2);
  assert.equal(media.qualities[0].label, 'Full HD');
  assert.equal(media.qualities[1].label, 'SD');
});

test('parseInstagramGraphqlPayload extracts carousel photos and ignores untrusted hosts', () => {
  const payload = {
    data: {
      shortcode_media: {
        shortcode: 'C9carousel',
        owner: { username: 'photo_acc' },
        edge_sidecar_to_children: {
          edges: [
            { node: { display_url: 'https://scontent-sin6-1.cdninstagram.com/v/p1.jpg' } },
            { node: { display_url: 'https://evil.example/hack.jpg' } },
            { node: { display_url: 'https://instagram.fdad3-6.fna.fbcdn.net/v/p2.jpg' } },
          ],
        },
      },
    },
  };

  const media = parseInstagramGraphqlPayload(payload, 'https://www.instagram.com/p/C9carousel/');
  assert.ok(media);
  assert.equal(media.images?.length, 2);
  assert.equal(media.qualities.length, 0);
});

test('parseInstagramEmbedHtml extracts SSR EmbeddedMediaImage, username, and caption', () => {
  const html = `
    <a class="UsernameText">world_record_egg</a>
    <img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/v/fallback.jpg" srcset="https://instagram.fdad3-6.fna.fbcdn.net/v/small.jpg 640w, https://instagram.fdad3-6.fna.fbcdn.net/v/full.jpg 1080w" />
    <div class="Caption"><a class="CaptionUsername">world_record_egg</a><br />Egg post &#x1f95a; <a href="/explore/tags/egg/">#egg</a><div class="CaptionComments"></div></div>
  `;

  const parsed = parseInstagramEmbedHtml(html, 'https://www.instagram.com/p/BsOGulcndj-/');
  assert.ok(parsed.media);
  assert.equal(parsed.media.author, '@world_record_egg');
  assert.equal(parsed.media.images?.[0].url, 'https://instagram.fdad3-6.fna.fbcdn.net/v/full.jpg');
  assert.match(parsed.media.title, /Egg post/);
});

test('parseInstagramMetaHtml extracts og:video when present', () => {
  const html = `
    <html><head>
      <meta property="og:title" content="Reel demo" />
      <meta property="og:video" content="https://scontent.cdninstagram.com/v/reel.mp4" />
      <meta property="og:image" content="https://scontent.cdninstagram.com/v/thumb.jpg" />
    </head></html>
  `;
  const media = parseInstagramMetaHtml(html, 'https://www.instagram.com/reel/Abc123/');
  assert.ok(media);
  assert.equal(media.qualities.length, 1);
  assert.equal(media.qualities[0].url, 'https://scontent.cdninstagram.com/v/reel.mp4');
});
