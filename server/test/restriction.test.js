const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Dynamically import the browser utilities from client
let browserUtils;

describe('Section 10 Test Cases (1 - 8): Domain Restriction & Normalization Suite', async () => {
  // Before tests run, load browserUtils
  test('0. Load browserUtils module cleanly', async () => {
    const modulePath = path.resolve(__dirname, '../../client/src/utils/browserUtils.js');
    browserUtils = await import(`file://${modulePath.replace(/\\/g, '/')}`);
    assert.ok(browserUtils.isHostRestricted, 'isHostRestricted should be exported');
    assert.ok(browserUtils.normalizeInputToUrl, 'normalizeInputToUrl should be exported');
    assert.ok(browserUtils.isDangerousScheme, 'isDangerousScheme should be exported');
  });

  // Test 1: Root restricted domain blocks navigation
  test('Test 1: Root restricted domain blocks navigation (youtube.com)', () => {
    const isRestricted = browserUtils.isHostRestricted('youtube.com');
    assert.equal(isRestricted, true, 'youtube.com must be restricted');

    const normalized = browserUtils.normalizeInputToUrl('youtube.com');
    assert.equal(normalized.isValid, true);
    assert.equal(browserUtils.isHostRestricted(normalized.url), true);
  });

  // Test 2: www subdomain blocks navigation
  test('Test 2: www subdomain blocks navigation (www.youtube.com)', () => {
    const isRestricted = browserUtils.isHostRestricted('www.youtube.com');
    assert.equal(isRestricted, true, 'www.youtube.com must be restricted');

    const normalized = browserUtils.normalizeInputToUrl('https://www.youtube.com');
    assert.equal(browserUtils.isHostRestricted(normalized.url), true);
  });

  // Test 3: Mobile subdomain blocks navigation
  test('Test 3: Mobile subdomain blocks navigation (m.youtube.com)', () => {
    const isRestricted = browserUtils.isHostRestricted('m.youtube.com');
    assert.equal(isRestricted, true, 'm.youtube.com must be restricted');

    const normalized = browserUtils.normalizeInputToUrl('https://m.youtube.com/watch?v=123');
    assert.equal(browserUtils.isHostRestricted(normalized.url), true);
  });

  // Test 4: Lookalike domain with restricted substring allowed
  test('Test 4: Lookalike domain with restricted substring allowed (youtube.com.example.org, notyoutube.com)', () => {
    assert.equal(
      browserUtils.isHostRestricted('youtube.com.example.org'),
      false,
      'youtube.com.example.org must NOT be restricted'
    );
    assert.equal(
      browserUtils.isHostRestricted('notyoutube.com'),
      false,
      'notyoutube.com must NOT be restricted'
    );
    assert.equal(
      browserUtils.isHostRestricted('fakeyoutube.com'),
      false,
      'fakeyoutube.com must NOT be restricted'
    );
    assert.equal(
      browserUtils.isHostRestricted('https://notinstagram.com'),
      false,
      'notinstagram.com must NOT be restricted'
    );
  });

  // Test 5: Valid search query with space resolves to search engine
  test('Test 5: Valid search query with space resolves to search engine (quantum computing basics)', () => {
    const result = browserUtils.normalizeInputToUrl('quantum computing basics', 'duckduckgo');
    assert.equal(result.isValid, true);
    assert.equal(result.isSearch, true, 'Input with spaces should be identified as search query');
    assert.match(result.url, /^https:\/\/duckduckgo\.com\/\?q=quantum%20computing%20basics/);
    assert.equal(
      browserUtils.isHostRestricted(result.url),
      false,
      'Search query URL must NOT trigger domain restriction'
    );
  });

  // Test 6: Valid search query with restricted substring resolves to search engine
  test('Test 6: Valid search query with restricted substring resolves to search engine (how to use youtube for educational research)', () => {
    const input = 'how to use youtube for educational research';
    const result = browserUtils.normalizeInputToUrl(input, 'google');
    assert.equal(result.isValid, true);
    assert.equal(result.isSearch, true, 'Queries containing restricted words must still resolve as search');
    assert.match(result.url, /^https:\/\/www\.google\.com\/search\?q=how%20to%20use%20youtube/);
    assert.equal(
      browserUtils.isHostRestricted(result.url),
      false,
      'Search engine target for queries with restricted words must NOT trigger restriction'
    );
  });

  // Test 7: Malformed URL input handles gracefully
  test('Test 7: Malformed URL input handles gracefully (htp:/missing-t.com)', () => {
    const result = browserUtils.normalizeInputToUrl('htp:/missing-t.com', 'duckduckgo');
    assert.equal(result.isValid, true, 'Malformed input must not crash; falls back gracefully');
    assert.ok(result.url, 'Must generate a valid navigation or search URL');
    assert.equal(result.isDangerousScheme, false);
  });

  // Test 8: Dangerous URI scheme rejected
  test('Test 8: Dangerous URI scheme rejected (javascript:alert(1), file:///etc/passwd, data:)', () => {
    const jsResult = browserUtils.normalizeInputToUrl('javascript:alert(1)');
    assert.equal(jsResult.isValid, false, 'javascript: scheme must be invalid');
    assert.equal(jsResult.isDangerousScheme, true, 'isDangerousScheme must be true');
    assert.equal(browserUtils.isDangerousScheme('javascript:alert(1)'), true);

    const fileResult = browserUtils.normalizeInputToUrl('file:///etc/passwd');
    assert.equal(fileResult.isDangerousScheme, true);
    assert.equal(browserUtils.isDangerousScheme('file:///C:/Windows'), true);

    const dataResult = browserUtils.normalizeInputToUrl('data:text/html,<script>alert(1)</script>');
    assert.equal(dataResult.isDangerousScheme, true);
  });
});
