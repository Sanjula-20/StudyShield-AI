import React, { useState, useEffect, useRef } from 'react';
import {
  Globe, Search, ExternalLink, ChevronLeft, ChevronRight,
  RotateCcw, Home, Lock, AlertTriangle, ShieldAlert, Sparkles, Check
} from 'lucide-react';
import {
  isHostRestricted,
  normalizeInputToUrl,
  STANDARD_BLOCKED_DOMAINS,
  formatDisplayUrl,
  getSearchEngineUrl
} from '../utils/browserUtils';
import { api } from '../api';

const DEFAULT_HOME_URL = '/api/proxy?q=google';

export default function InAppBrowser({
  session = {},
  restrictedDomains = STANDARD_BLOCKED_DOMAINS,
  onBlockedAttempt,
  onExternalOpen
}) {
  // Configured search engine: 'duckduckgo' | 'google' | 'bing' | 'wikipedia'
  const [searchEngine, setSearchEngine] = useState(() => {
    return localStorage.getItem('studyshield_search_engine') || 'duckduckgo';
  });

  // Current address bar input
  const [inputVal, setInputVal] = useState('https://www.google.com');

  // Active Browser View Mode: 'frame' | 'blocked' | 'framing_refused' | 'dangerous_scheme'
  const [viewMode, setViewMode] = useState('frame');
  const [blockedDomain, setBlockedDomain] = useState('');
  const [activeFrameUrl, setActiveFrameUrl] = useState(DEFAULT_HOME_URL);
  const [iframeKey, setIframeKey] = useState(0);

  // Loading indicator
  const [isLoading, setIsLoading] = useState(false);
  const loadingTimerRef = useRef(null);

  // History stack: [{ url, displayUrl, viewMode, blockedDomain }]
  const [history, setHistory] = useState([
    {
      url: DEFAULT_HOME_URL,
      displayUrl: 'https://www.google.com',
      viewMode: 'frame',
      blockedDomain: ''
    }
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // Save search engine preference
  const handleEngineChange = (e) => {
    const newEngine = e.target.value;
    setSearchEngine(newEngine);
    localStorage.setItem('studyshield_search_engine', newEngine);
  };

  const startLoading = () => {
    setIsLoading(true);
    if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
    // Safety timeout: clear loading bar after 5 seconds even if iframe doesn't notify
    loadingTimerRef.current = setTimeout(() => {
      setIsLoading(false);
    }, 5000);
  };

  const finishLoading = () => {
    if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
    setIsLoading(false);
  };

  /**
   * Main Navigation Dispatcher
   */
  const navigateTo = async (rawInput, pushHistory = true) => {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return;

    startLoading();

    // 1. Normalize input
    const normalized = normalizeInputToUrl(trimmed, searchEngine);

    // 2. Dangerous Scheme Rejection
    if (normalized.isDangerousScheme) {
      finishLoading();
      setViewMode('dangerous_scheme');
      setInputVal(trimmed);
      if (pushHistory) {
        recordHistory({
          url: '',
          displayUrl: trimmed,
          viewMode: 'dangerous_scheme',
          blockedDomain: ''
        });
      }
      return;
    }

    const targetUrl = normalized.url;
    const targetHost = normalized.hostname;

    // 3. Centralized RFC-compliant restriction check
    const isRestricted = isHostRestricted(targetUrl, restrictedDomains);

    if (isRestricted) {
      finishLoading();
      setViewMode('blocked');
      setBlockedDomain(targetHost || trimmed);
      setInputVal(targetUrl);

      if (onBlockedAttempt) {
        onBlockedAttempt(targetHost || trimmed);
      }

      if (pushHistory) {
        recordHistory({
          url: targetUrl,
          displayUrl: targetUrl,
          viewMode: 'blocked',
          blockedDomain: targetHost || trimmed
        });
      }
      return;
    }

    // 4. Allowed navigation: check if destination is internal proxy or direct URL
    setInputVal(normalized.displayUrl || targetUrl);

    // If destination is Google/ChatGPT via backend proxy
    if (targetUrl.startsWith('/api/proxy') || targetHost === 'localhost' || targetHost === '127.0.0.1') {
      setViewMode('frame');
      setActiveFrameUrl(targetUrl);
      setIframeKey(k => k + 1);

      if (pushHistory) {
        recordHistory({
          url: targetUrl,
          displayUrl: normalized.displayUrl || targetUrl,
          viewMode: 'frame',
          blockedDomain: ''
        });
      }
      return;
    }

    // If destination is an external site, check if it allows iframe embedding
    try {
      const framingCheck = await api.checkFraming(targetUrl);
      if (framingCheck && framingCheck.refusesFraming) {
        finishLoading();
        setViewMode('framing_refused');
        setActiveFrameUrl(targetUrl);

        if (pushHistory) {
          recordHistory({
            url: targetUrl,
            displayUrl: targetUrl,
            viewMode: 'framing_refused',
            blockedDomain: ''
          });
        }
        return;
      }
    } catch (e) {
      // If check fails or network error, proceed to frame directly
    }

    // Standard frame load
    setViewMode('frame');
    setActiveFrameUrl(targetUrl);
    setIframeKey(k => k + 1);

    if (pushHistory) {
      recordHistory({
        url: targetUrl,
        displayUrl: targetUrl,
        viewMode: 'frame',
        blockedDomain: ''
      });
    }
  };

  const recordHistory = (entry) => {
    setHistory(prev => {
      const next = prev.slice(0, historyIndex + 1);
      return [...next, entry];
    });
    setHistoryIndex(prev => prev + 1);
  };

  /**
   * History Navigation: Back
   */
  const handleBack = () => {
    if (historyIndex > 0) {
      const targetIdx = historyIndex - 1;
      const item = history[targetIdx];
      setHistoryIndex(targetIdx);
      setInputVal(item.displayUrl || item.url);
      setViewMode(item.viewMode);
      setBlockedDomain(item.blockedDomain || '');
      if (item.url) {
        setActiveFrameUrl(item.url);
        setIframeKey(k => k + 1);
      }
    }
  };

  /**
   * History Navigation: Forward
   */
  const handleForward = () => {
    if (historyIndex < history.length - 1) {
      const targetIdx = historyIndex + 1;
      const item = history[targetIdx];
      setHistoryIndex(targetIdx);
      setInputVal(item.displayUrl || item.url);
      setViewMode(item.viewMode);
      setBlockedDomain(item.blockedDomain || '');
      if (item.url) {
        setActiveFrameUrl(item.url);
        setIframeKey(k => k + 1);
      }
    }
  };

  /**
   * Reload current page
   */
  const handleReload = () => {
    startLoading();
    setIframeKey(k => k + 1);
  };

  /**
   * Home button: Return to configured search engine / home
   */
  const handleHome = () => {
    setInputVal('https://www.google.com');
    navigateTo(DEFAULT_HOME_URL);
  };

  /**
   * Open in safe tab with focus violation exemption
   */
  const handleOpenExternalTab = (url) => {
    if (onExternalOpen) {
      onExternalOpen();
    }
    const cleanUrl = url && url.startsWith('http') ? url : `https://${inputVal}`;
    window.open(cleanUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        gap: '12px',
        position: 'relative'
      }}
    >
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--glass-border)',
          paddingBottom: '10px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Globe size={20} color="var(--primary)" />
          <h3 style={{ fontSize: '1.05rem', fontWeight: '700', margin: 0 }}>
            StudyShield In-App Browser
          </h3>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>Search Engine:</span>
            <select
              value={searchEngine}
              onChange={handleEngineChange}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--glass-border)',
                borderRadius: '6px',
                color: 'var(--text-main)',
                fontSize: '0.78rem',
                padding: '3px 8px',
                outline: 'none',
                cursor: 'pointer'
              }}
            >
              <option value="duckduckgo">DuckDuckGo</option>
              <option value="google">Google</option>
              <option value="bing">Bing</option>
              <option value="wikipedia">Wikipedia</option>
            </select>
          </label>
          <span className="badge badge-cyan">RFC Hostname Protected</span>
        </div>
      </div>

      {/* Quick Academic Preset Chips */}
      <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
        <button
          type="button"
          onClick={() => { setInputVal('google'); navigateTo('google'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--primary-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--primary)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          🔍 Google Search
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('chatgpt'); navigateTo('chatgpt'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', color: 'var(--emerald)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          🤖 ChatGPT Studio
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('geeksforgeeks.org'); navigateTo('geeksforgeeks.org'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--emerald-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--emerald)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          💻 GeeksforGeeks
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('leetcode.com'); navigateTo('leetcode.com'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--accent-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--accent)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          🧩 LeetCode
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('wikipedia.org'); navigateTo('wikipedia.org'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--primary-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--primary)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          🌐 Wikipedia
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('developer.mozilla.org'); navigateTo('developer.mozilla.org'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--primary-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--primary)', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          📚 MDN Docs
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('youtube.com'); navigateTo('youtube.com'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--rose-light)', border: '1px solid rgba(244, 63, 94, 0.3)', color: '#fb7185', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          ▶️ YouTube (Restricted Test)
        </button>
        <button
          type="button"
          onClick={() => { setInputVal('instagram.com'); navigateTo('instagram.com'); }}
          style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--rose-light)', border: '1px solid rgba(244, 63, 94, 0.3)', color: '#fb7185', cursor: 'pointer', fontWeight: '600', whiteSpace: 'nowrap' }}
        >
          📷 Instagram (Restricted Test)
        </button>
      </div>

      {/* Navigation Toolbar */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button
          type="button"
          onClick={handleBack}
          disabled={historyIndex <= 0}
          className="btn btn-secondary"
          style={{
            padding: '8px 12px',
            minHeight: '40px',
            opacity: historyIndex <= 0 ? 0.45 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          title="Back"
        >
          <ChevronLeft size={20} color={historyIndex <= 0 ? 'var(--text-dim)' : 'var(--primary)'} />
        </button>

        <button
          type="button"
          onClick={handleForward}
          disabled={historyIndex >= history.length - 1}
          className="btn btn-secondary"
          style={{
            padding: '8px 12px',
            minHeight: '40px',
            opacity: historyIndex >= history.length - 1 ? 0.45 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          title="Forward"
        >
          <ChevronRight size={20} color={historyIndex >= history.length - 1 ? 'var(--text-dim)' : 'var(--primary)'} />
        </button>

        <button
          type="button"
          onClick={handleReload}
          className="btn btn-secondary"
          style={{
            padding: '8px 12px',
            minHeight: '40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          title="Reload Page"
        >
          <RotateCcw size={18} color="var(--primary)" />
        </button>

        <button
          type="button"
          onClick={handleHome}
          className="btn btn-secondary"
          style={{
            padding: '8px 12px',
            minHeight: '40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          title="Home"
        >
          <Home size={18} color="var(--primary)" />
        </button>

        {/* Address Bar Form */}
        <form
          onSubmit={(e) => { e.preventDefault(); navigateTo(inputVal); }}
          style={{ flex: 1, display: 'flex', gap: '8px' }}
        >
          <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
            <input
              type="text"
              placeholder="Search academic topics or enter URL (e.g., Data Structures, Wikipedia)..."
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              className="input-field"
              style={{
                width: '100%',
                fontSize: '0.88rem',
                paddingRight: '32px'
              }}
            />
            {inputVal && (
              <button
                type="button"
                onClick={() => setInputVal('')}
                style={{
                  position: 'absolute',
                  right: '8px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  fontSize: '1rem',
                  padding: '4px'
                }}
                title="Clear"
              >
                ✕
              </button>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ padding: '0 18px', fontSize: '0.85rem' }}
          >
            Go / Search
          </button>

          {activeFrameUrl && viewMode !== 'blocked' && (
            <button
              type="button"
              onClick={() => handleOpenExternalTab(activeFrameUrl)}
              className="btn btn-secondary"
              style={{
                padding: '0 14px',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
              title="Open full page in browser tab (Study Mode Exemption)"
            >
              <span>Open Tab</span>
              <ExternalLink size={14} />
            </button>
          )}
        </form>
      </div>

      {/* Loading Progress Bar */}
      {isLoading && (
        <div
          style={{
            height: '3px',
            width: '100%',
            background: 'rgba(138, 180, 248, 0.2)',
            borderRadius: '2px',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              height: '100%',
              width: '60%',
              background: 'linear-gradient(90deg, var(--primary), var(--cyan))',
              animation: 'pulse 1.2s infinite ease-in-out'
            }}
          />
        </div>
      )}

      {/* Browser View Container */}
      <div
        style={{
          flex: 1,
          position: 'relative',
          borderRadius: '12px',
          overflow: 'hidden',
          border: '1px solid var(--glass-border)',
          minHeight: '750px',
          height: '78vh',
          background: 'var(--bg-surface)'
        }}
      >
        {/* VIEW 1: RESTRICTED SITE BLOCKED */}
        {viewMode === 'blocked' && (
          <div
            style={{
              width: '100%',
              height: '100%',
              background: '#090d16',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '28px',
              textAlign: 'center'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(244, 63, 94, 0.2)',
                border: '2px solid #f43f5e',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Lock size={32} color="#fb7185" />
            </div>

            <span
              className="badge badge-rose"
              style={{ marginBottom: '12px', fontSize: '0.78rem' }}
            >
              🚫 ACCESS DENIED BY STUDYSHIELD POLICY
            </span>

            <h3 style={{ fontSize: '1.4rem', fontWeight: '800', margin: '6px 0', color: '#ffffff' }}>
              Website "{blockedDomain.toUpperCase()}" Is Restricted
            </h3>

            <p
              style={{
                color: '#cbd5e1',
                fontSize: '0.88rem',
                maxWidth: '460px',
                lineHeight: '1.6',
                marginBottom: '24px'
              }}
            >
              Social media and entertainment websites are strictly prohibited while studying <strong>{session.topic || 'your topic'}</strong>.
              Your focus session timer continues running uninterrupted. Google Search, ChatGPT, and educational portals remain available.
            </p>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                onClick={() => {
                  setInputVal('google');
                  navigateTo('google');
                }}
                className="btn btn-primary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                <Search size={16} /> Open Google Search
              </button>

              <button
                type="button"
                onClick={() => {
                  setInputVal('chatgpt');
                  navigateTo('chatgpt');
                }}
                className="btn btn-secondary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                🤖 Open ChatGPT
              </button>

              <button
                type="button"
                onClick={handleHome}
                className="btn btn-secondary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                <Home size={16} /> Return to Home
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: FRAMING LIMITATION ERROR (X-Frame-Options: DENY / SAMEORIGIN) */}
        {viewMode === 'framing_refused' && (
          <div
            style={{
              width: '100%',
              height: '100%',
              background: '#0d1117',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '28px',
              textAlign: 'center'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(234, 179, 8, 0.15)',
                border: '2px solid #eab308',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <AlertTriangle size={32} color="#facc15" />
            </div>

            <span
              className="badge badge-purple"
              style={{ marginBottom: '12px', fontSize: '0.78rem' }}
            >
              ℹ️ EMBEDDING REFUSED BY TARGET SERVER
            </span>

            <h3 style={{ fontSize: '1.35rem', fontWeight: '800', margin: '6px 0', color: '#ffffff' }}>
              External Site Does Not Permit In-App Framing
            </h3>

            <p
              style={{
                color: '#cbd5e1',
                fontSize: '0.88rem',
                maxWidth: '480px',
                lineHeight: '1.6',
                marginBottom: '24px'
              }}
            >
              The requested website sends strict security headers (<code>X-Frame-Options: SAMEORIGIN</code> or <code>DENY</code>) to prevent embedding inside iframes.
              StudyShield enforces strict security standards and does not strip SSL headers. You can open this resource directly in an allowed study tab or use safe study alternatives.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => handleOpenExternalTab(activeFrameUrl)}
                className="btn btn-primary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                <ExternalLink size={16} /> Open in Allowed Study Tab
              </button>

              <button
                type="button"
                onClick={() => {
                  const wikiSearch = `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(session.topic || 'Computer Science')}`;
                  setInputVal(wikiSearch);
                  navigateTo(wikiSearch);
                }}
                className="btn btn-secondary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                🌐 Search Wikipedia
              </button>

              <button
                type="button"
                onClick={handleHome}
                className="btn btn-secondary"
                style={{ padding: '10px 18px', fontSize: '0.85rem' }}
              >
                <Home size={16} /> Return to Home
              </button>
            </div>
          </div>
        )}

        {/* VIEW 3: DANGEROUS SCHEME REJECTED */}
        {viewMode === 'dangerous_scheme' && (
          <div
            style={{
              width: '100%',
              height: '100%',
              background: '#090d16',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '28px',
              textAlign: 'center'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(239, 68, 68, 0.2)',
                border: '2px solid #ef4444',
                marginBottom: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <ShieldAlert size={32} color="#f87171" />
            </div>

            <span
              className="badge badge-rose"
              style={{ marginBottom: '12px', fontSize: '0.78rem' }}
            >
              ⚠️ UNSAFE URI SCHEME REJECTED
            </span>

            <h3 style={{ fontSize: '1.35rem', fontWeight: '800', margin: '6px 0', color: '#ffffff' }}>
              Dangerous Protocol Blocked
            </h3>

            <p
              style={{
                color: '#cbd5e1',
                fontSize: '0.88rem',
                maxWidth: '460px',
                lineHeight: '1.6',
                marginBottom: '24px'
              }}
            >
              Protocols such as <code>javascript:</code>, <code>data:</code>, and <code>file:</code> are strictly forbidden to protect your security and privacy.
            </p>

            <button
              type="button"
              onClick={handleHome}
              className="btn btn-primary"
              style={{ padding: '10px 18px', fontSize: '0.85rem' }}
            >
              <Home size={16} /> Return to Safety
            </button>
          </div>
        )}

        {/* VIEW 4: ACTIVE IFRAME */}
        {viewMode === 'frame' && (
          <iframe
            key={iframeKey}
            src={activeFrameUrl || DEFAULT_HOME_URL}
            onLoad={finishLoading}
            style={{
              width: '100%',
              height: '100%',
              border: 0,
              background: '#202124'
            }}
            title="In-App Web Browser"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          />
        )}
      </div>
    </div>
  );
}
