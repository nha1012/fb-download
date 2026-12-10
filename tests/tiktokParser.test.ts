import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTikTokHtml, parseTikWmResponse } from '../src/extractors/tiktokParser.js';

test('parseTikWmResponse extracts HD, SD, Watermark, and MP3 qualities and deduplicates URLs', () => {
  const payload = {
    code: 0,
    msg: 'success',
    data: {
      id: '6718335390845095173',
      title: 'Cute dog video',
      duration: 10,
      cover: 'https://p16-common-sign.tiktokcdn-us.com/cover.jpg',
      hdplay: 'https://v16-notes.tiktokcdn-us.com/hd.mp4',
      play: 'https://v19.tiktokcdn-us.com/sd.mp4',
      wmplay: 'https://v19.tiktokcdn-us.com/sd.mp4', // duplicate of play -> skipped
      music: 'https://v16-ies-music.tiktokcdn-us.com/audio.mp3',
      author: {
        unique_id: 'scout2015',
        nickname: 'Scout, Suki & Stella',
      },
    },
  };

  const result = parseTikWmResponse(
    payload,
    'https://www.tiktok.com/@scout2015/video/6718335390845095173'
  );
  assert.ok(result);
  assert.equal(result.platform, 'tiktok');
  assert.equal(result.extractorUsed, 'tikwm');
  assert.equal(result.author, 'Scout, Suki & Stella');
  assert.equal(result.durationSeconds, 10);
  assert.equal(result.qualities.length, 3);
  assert.deepEqual(
    result.qualities.map((q) => ({ label: q.label, ext: q.ext })),
    [
      { label: 'Full HD', ext: 'mp4' },
      { label: 'SD', ext: 'mp4' },
      { label: 'MP3', ext: 'mp3' },
    ]
  );
});

test('parseTikWmResponse ignores untrusted non-TikTok CDN URLs', () => {
  const result = parseTikWmResponse(
    {
      code: 0,
      data: {
        hdplay: 'http://127.0.0.1:8080/evil.mp4',
        play: 'https://evil.example/video.mp4',
      },
    },
    'https://www.tiktok.com/@user/video/123'
  );
  assert.equal(result, null);
});

test('parseTikTokHtml extracts streams from __UNIVERSAL_DATA_FOR_REHYDRATION__', () => {
  const hydration = {
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            id: '7000000000000000001',
            desc: 'Hydration test video',
            author: { nickname: 'Creator TT' },
            video: {
              duration: 14,
              width: 720,
              height: 1280,
              cover: 'https://p16-sign.tiktokcdn.com/thumb.jpg',
              playAddr: 'https://v16-webapp-prime.tiktok.com/video/tos/no-wm.mp4',
              bitrateInfo: [
                {
                  PlayAddr: {
                    Width: 1080,
                    Height: 1920,
                    UrlList: ['https://v16-webapp-prime.tiktok.com/video/tos/1080.mp4'],
                  },
                },
              ],
            },
          },
        },
      },
    },
  };

  const html = `<html><head></head><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(hydration)}</script></body></html>`;
  const result = parseTikTokHtml(html, 'https://www.tiktok.com/@creator/video/7000000000000000001');

  assert.ok(result);
  assert.equal(result.platform, 'tiktok');
  assert.equal(result.extractorUsed, 'direct');
  assert.equal(result.title, 'Hydration test video');
  assert.equal(result.author, 'Creator TT');
  assert.equal(result.qualities.length, 2);
  assert.equal(result.qualities[0].label, 'Full HD');
  assert.equal(result.qualities[0].resolution, '1080x1920');
});

test('parseTikWmResponse extracts TikTok photo slideshow images + MP3 without bogus MP4', () => {
  const result = parseTikWmResponse(
    {
      code: 0,
      data: {
        id: '7300000000000000000',
        title: 'Travel slideshow #travel',
        play: 'https://v16-ies-music.tiktokcdn-us.com/dummy-audio.mp3',
        music: 'https://v16-ies-music.tiktokcdn-us.com/bg-music.mp3',
        images: [
          'https://p19-sign.tiktokcdn-us.com/img1.jpg',
          'https://p16-sign.tiktokcdn-us.com/img2.jpg',
          'https://evil.example/ignored.jpg',
        ],
        author: { nickname: 'Traveler' },
      },
    },
    'https://www.tiktok.com/@traveler/photo/7300000000000000000'
  );

  assert.ok(result);
  assert.equal(result.images?.length, 2);
  assert.equal(result.images?.[0].url, 'https://p19-sign.tiktokcdn-us.com/img1.jpg');
  assert.equal(result.qualities.length, 1);
  assert.equal(result.qualities[0].label, 'MP3');
  assert.equal(result.qualities[0].ext, 'mp3');
});

test('parseTikTokHtml extracts imagePost slideshow and music URL', () => {
  const hydration = {
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            id: '7311111111111111111',
            desc: 'Photo dump',
            music: { title: 'Chill Beat', playUrl: 'https://sf16-ies-music.tiktokcdn.com/chill.mp3' },
            imagePost: {
              images: [
                { imageURL: { urlList: ['https://p16-sign.tiktokcdn.com/slide-1.jpg'] }, imageWidth: 1080, imageHeight: 1440 },
                { imageURL: { urlList: ['https://p16-sign.tiktokcdn.com/slide-2.jpg'] }, imageWidth: 1080, imageHeight: 1440 },
              ],
            },
          },
        },
      },
    },
  };

  const html = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(hydration)}</script>`;
  const result = parseTikTokHtml(html, 'https://www.tiktok.com/@u/photo/7311111111111111111');
  assert.ok(result);
  assert.equal(result.images?.length, 2);
  assert.equal(result.qualities.length, 1);
  assert.equal(result.qualities[0].label, 'MP3');
});

test('parseTikWmResponse resolves relative TikWM media URLs and accepts new TikTok CDN suffixes', () => {
  const result = parseTikWmResponse(
    {
      code: 0,
      data: {
        id: '7692390013744614676',
        title: 'anh gọi là em iu điii #viralvideo',
        hdplay: '/video/media/hdplay/7692390013744614676.mp4',
        play: 'https://v16.tiktokrow-cdn.com/stream.mp4',
      },
    },
    'https://www.tiktok.com/@lanhxinhyeu06/video/7692390013744614676'
  );

  assert.ok(result);
  assert.equal(result.qualities[0].url, 'https://www.tikwm.com/video/media/hdplay/7692390013744614676.mp4');
  assert.equal(result.qualities[1].url, 'https://v16.tiktokrow-cdn.com/stream.mp4');
});
