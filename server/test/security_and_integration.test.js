const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { isSsrfSafeUrl, isHostSsrfSafe } = require('../utils/ssrfValidator');
const { searchEducationalVideos } = require('../services/youtubeService');

describe('Section 10 Test Cases (18 - 20): YouTube Education & SSRF Security Tests', () => {

  // Test 18: Controlled educational YouTube search functions within restrictions
  test('Test 18: Controlled educational YouTube search functions within restrictions', async () => {
    // 1. Search for educational topic
    const result = await searchEducationalVideos('calculus derivatives', 'Mathematics', 'Calculus');
    assert.ok(result, 'Must return result object');
    assert.equal(result.isBlocked, false, 'Educational search must not be blocked');
    assert.ok(Array.isArray(result.items), 'Must return array of videos');
    assert.ok(result.items.length > 0, 'Must return at least 1 educational video');

    // Video items must have valid embed properties
    const firstVideo = result.items[0];
    assert.ok(firstVideo.id || firstVideo.videoId, 'Video must have embed ID');
    assert.ok(firstVideo.title, 'Video must have title');

    // 2. Direct navigation to unrestricted youtube.com remains strictly restricted
    const modulePath = path.resolve(__dirname, '../../client/src/utils/browserUtils.js');
    const browserUtils = await import(`file://${modulePath.replace(/\\/g, '/')}`);
    assert.equal(
      browserUtils.isHostRestricted('youtube.com'),
      true,
      'Direct navigation to youtube.com remains strictly restricted while in-app educational search works'
    );
  });

  // Test 19: Missing YouTube API key falls back gracefully
  test('Test 19: Missing YouTube API key falls back gracefully without crashing or fabricating fake results', async () => {
    const originalApiKey = process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_API_KEY;

    try {
      const result = await searchEducationalVideos('linear algebra eigenvalues', 'Mathematics', '');
      assert.ok(result, 'Result should exist even when API key is missing');
      assert.ok(Array.isArray(result.items), 'Items should be an array');
      assert.ok(result.items.length > 0, 'Educational curated fallback provides real educational materials');

      // Check that videos are legitimate educational videos with titles and descriptions
      for (const item of result.items) {
        assert.ok(item.title, 'Video item must have a valid title');
        assert.ok(item.videoId || item.id, 'Video must have real video ID');
      }
    } finally {
      if (originalApiKey) {
        process.env.YOUTUBE_API_KEY = originalApiKey;
      }
    }
  });

  // Test 20: Backend proxy/search endpoint rejects SSRF attempts
  test('Test 20: Backend proxy/search endpoint rejects SSRF attempts', () => {
    const dangerousUrls = [
      'http://localhost:5000/api/sessions',
      'http://127.0.0.1:27017',
      'http://127.0.0.1:5000',
      'http://169.254.169.254/latest/meta-data/',
      'http://169.254.169.254/computeMetadata/v1/',
      'http://10.0.0.1/admin',
      'http://172.16.0.1/internal',
      'http://192.168.1.1/router',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://[::1]:5000/api/sessions'
    ];

    for (const dangerousUrl of dangerousUrls) {
      const isSafe = isSsrfSafeUrl(dangerousUrl);
      assert.equal(
        isSafe,
        false,
        `SSRF Protection failed: ${dangerousUrl} should be blocked but was allowed`
      );
    }

    // Legit public academic URLs must be permitted
    const legitimateUrls = [
      'https://en.wikipedia.org/wiki/Computer_science',
      'https://www.geeksforgeeks.org/data-structures',
      'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
      'https://duckduckgo.com/?q=physics',
      'https://leetcode.com/problemset/all/'
    ];

    for (const legitUrl of legitimateUrls) {
      assert.equal(
        isSsrfSafeUrl(legitUrl),
        true,
        `Legitimate academic site ${legitUrl} should be allowed by SSRF validator`
      );
    }
  });
});
