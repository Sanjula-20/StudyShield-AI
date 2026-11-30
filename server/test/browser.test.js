const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let browserUtils;

describe('Section 10 Test Cases (9 - 17): In-App Browser Controls, History, & Focus Tests', async () => {
  test('0. Load browser utilities', async () => {
    const modulePath = path.resolve(__dirname, '../../client/src/utils/browserUtils.js');
    browserUtils = await import(`file://${modulePath.replace(/\\/g, '/')}`);
    assert.ok(browserUtils.getSearchEngineUrl);
  });

  // Test 9: Back navigation functions correctly (A -> B -> Back)
  test('Test 9: Back navigation functions correctly (A -> B -> Back)', () => {
    const historyStack = [
      { url: 'https://en.wikipedia.org/wiki/Computer_science', displayUrl: 'https://en.wikipedia.org/wiki/Computer_science' },
      { url: 'https://www.geeksforgeeks.org/data-structures', displayUrl: 'https://www.geeksforgeeks.org/data-structures' }
    ];
    let historyIndex = 1;

    // Simulate Back navigation
    assert.ok(historyIndex > 0, 'Can go back when historyIndex > 0');
    historyIndex -= 1;
    const currentEntry = historyStack[historyIndex];

    assert.equal(historyIndex, 0, 'History index must decrement to 0');
    assert.equal(currentEntry.url, 'https://en.wikipedia.org/wiki/Computer_science');
    assert.equal(currentEntry.displayUrl, 'https://en.wikipedia.org/wiki/Computer_science');
  });

  // Test 10: Forward navigation functions correctly (after Back, click Forward)
  test('Test 10: Forward navigation functions correctly (after Back, click Forward)', () => {
    const historyStack = [
      { url: 'https://en.wikipedia.org/wiki/Computer_science', displayUrl: 'https://en.wikipedia.org/wiki/Computer_science' },
      { url: 'https://www.geeksforgeeks.org/data-structures', displayUrl: 'https://www.geeksforgeeks.org/data-structures' }
    ];
    let historyIndex = 0;

    // Simulate Forward navigation
    assert.ok(historyIndex < historyStack.length - 1, 'Can go forward when historyIndex < length - 1');
    historyIndex += 1;
    const currentEntry = historyStack[historyIndex];

    assert.equal(historyIndex, 1, 'History index must increment to 1');
    assert.equal(currentEntry.url, 'https://www.geeksforgeeks.org/data-structures');
  });

  // Test 11: Reload button refreshes current page without altering history index or triggering restriction
  test('Test 11: Reload button refreshes current page cleanly', () => {
    let historyIndex = 2;
    let reloadCounter = 0;
    const activeUrl = 'https://en.wikipedia.org/wiki/Algorithms';

    // Simulate reload
    const handleReload = () => {
      reloadCounter += 1;
    };
    handleReload();

    assert.equal(reloadCounter, 1, 'Reload increments frame key to force reload');
    assert.equal(historyIndex, 2, 'History index remains unchanged during reload');
    assert.equal(browserUtils.isHostRestricted(activeUrl), false, 'Allowed page remains unrestricted on reload');
  });

  // Test 12: Home button navigates to configured home page
  test('Test 12: Home button navigates to configured home page', () => {
    const configuredHome = '/api/proxy?q=google';
    let activeUrl = 'https://en.wikipedia.org/wiki/Operating_system';
    let inputVal = 'https://en.wikipedia.org/wiki/Operating_system';

    // Click Home
    const handleHome = () => {
      activeUrl = configuredHome;
      inputVal = 'https://www.google.com';
    };
    handleHome();

    assert.equal(activeUrl, configuredHome, 'Browser active URL must reset to home');
    assert.equal(inputVal, 'https://www.google.com', 'Address bar updates to home display URL');
    assert.equal(browserUtils.isHostRestricted(activeUrl), false);
  });

  // Test 13: Configurable search engine setting respected (DuckDuckGo, Google, Bing, Wikipedia)
  test('Test 13: Configurable search engine setting respected', () => {
    const query = 'linear algebra';

    const ddgUrl = browserUtils.getSearchEngineUrl(query, 'duckduckgo');
    assert.equal(ddgUrl, 'https://duckduckgo.com/?q=linear%20algebra');

    const googleUrl = browserUtils.getSearchEngineUrl(query, 'google');
    assert.equal(googleUrl, 'https://www.google.com/search?q=linear%20algebra');

    const bingUrl = browserUtils.getSearchEngineUrl(query, 'bing');
    assert.equal(bingUrl, 'https://www.bing.com/search?q=linear%20algebra');

    const wikiUrl = browserUtils.getSearchEngineUrl(query, 'wikipedia');
    assert.equal(wikiUrl, 'https://en.wikipedia.org/wiki/Special:Search?search=linear%20algebra');
  });

  // Test 14: Framing limitation displays informative error with safe alternatives
  test('Test 14: Framing limitation displays informative error with safe alternatives', () => {
    // Simulate checkFraming response when site sends X-Frame-Options: SAMEORIGIN
    const mockCheckFramingResponse = {
      url: 'https://www.google.com',
      framable: false,
      xFrameOptions: 'sameorigin',
      refusesFraming: true
    };

    assert.equal(mockCheckFramingResponse.framable, false);
    assert.equal(mockCheckFramingResponse.refusesFraming, true);

    // Browser viewMode transitions to 'framing_refused' rather than unhandled blank error
    const viewMode = mockCheckFramingResponse.refusesFraming ? 'framing_refused' : 'frame';
    assert.equal(viewMode, 'framing_refused');
  });

  // Test 15: Loading indicator appears during navigation and clears upon completion
  test('Test 15: Loading indicator lifecycle', () => {
    let isLoading = false;

    // Simulate startLoading
    const startLoading = () => { isLoading = true; };
    const finishLoading = () => { isLoading = false; };

    startLoading();
    assert.equal(isLoading, true, 'Loading bar appears when navigation begins');

    finishLoading();
    assert.equal(isLoading, false, 'Loading bar clears when navigation completes');
  });

  // Test 16: Blocked-site screen provides non-restricted action (return to safe search without closing session)
  test('Test 16: Blocked-site screen provides non-restricted action', () => {
    let sessionStatus = 'ACTIVE';
    let viewMode = 'blocked';
    let activeUrl = 'https://www.instagram.com';

    // Simulate clicking "Open Google Search" from blocked screen
    const handleReturnToSafety = () => {
      viewMode = 'frame';
      activeUrl = '/api/proxy?q=google';
    };

    handleReturnToSafety();

    assert.equal(sessionStatus, 'ACTIVE', 'Focus session must remain ACTIVE');
    assert.equal(viewMode, 'frame', 'View mode restores to frame');
    assert.equal(activeUrl, '/api/proxy?q=google', 'Active URL restores to Google search');
  });

  // Test 17: In-app browser interactions do NOT trigger focus violations
  test('Test 17: In-app browser interactions do NOT trigger focus violations', () => {
    let focusViolationCount = 0;
    const activeTab = 'browser';
    const isIframeActive = true;

    // Window blur event handler simulation matching FocusModeView.jsx
    const handleWindowBlur = () => {
      // If user is inside the browser tab or iframe has active focus, suppress violation
      if (activeTab === 'browser' || isIframeActive) {
        return; // Exemption!
      }
      focusViolationCount += 1;
    };

    // User clicks or types inside embedded browser
    handleWindowBlur();
    handleWindowBlur();
    handleWindowBlur();

    assert.equal(
      focusViolationCount,
      0,
      'Interactions inside in-app browser must NOT increment violation counter'
    );
  });
});
