const express = require('express');
const router = express.Router();
const { askAiTutor } = require('../services/aiService');
const { isSsrfSafeUrl } = require('../utils/ssrfValidator');

/**
 * RESTRICTED / ENTERTAINMENT KEYWORD INTERCEPTOR
 * Block social media and entertainment (Instagram, YouTube, TikTok, Snapchat, Facebook, Twitter, Threads, Reddit, movies/comedy clips).
 * Note: Google Search, ChatGPT, Wikipedia, NEC LMS, and educational resources are allowed.
 */
const RESTRICTED_PATTERNS = [
  /youtube\.com|instagram\.com|snapchat\.com|threads\.net|tiktok\.com|facebook\.com|twitter\.com|x\.com|reddit\.com|netflix\.com|hulu\.com|primevideo\.com|hotstar\.com/i,
  /movie|movies|comedy|tv show|tvshow|web series|film|trailer|funny video|entertainment|reels|shorts|roast|funny clips|funny reel/i
];

/**
 * GET /api/proxy/check-framing
 * Safe endpoint to determine if an external site allows iframe embedding (checks X-Frame-Options & CSP frame-ancestors).
 * Strict SSRF protection applies.
 */
router.get('/check-framing', async (req, res) => {
  const targetUrl = (req.query.url || '').trim();

  if (!targetUrl) {
    return res.status(400).json({ error: 'URL parameter is required.' });
  }

  // SSRF Validation
  if (!isSsrfSafeUrl(targetUrl)) {
    return res.status(403).json({
      error: 'SSRF protection: Target URL resolves to an internal, loopback, or cloud metadata address.',
      framable: false,
      ssrfBlocked: true
    });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    let checkRes;
    try {
      checkRes = await fetch(targetUrl, {
        method: 'HEAD',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        },
        signal: controller.signal
      });
    } catch (headErr) {
      // Some servers return 405 Method Not Allowed or reject HEAD; fallback to lightweight GET
      checkRes = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Range': 'bytes=0-1024'
        },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const xFrameOptions = (checkRes.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (checkRes.headers.get('content-security-policy') || '').toLowerCase();

    const refusesFraming =
      xFrameOptions === 'deny' ||
      xFrameOptions === 'sameorigin' ||
      (csp.includes('frame-ancestors') && !csp.includes("frame-ancestors *") && !csp.includes("frame-ancestors 'self' *"));

    return res.json({
      url: targetUrl,
      framable: !refusesFraming,
      status: checkRes.status,
      xFrameOptions: xFrameOptions || null,
      refusesFraming
    });
  } catch (err) {
    return res.json({
      url: targetUrl,
      framable: false,
      error: err.message,
      refusesFraming: true
    });
  }
});

/**
 * GET /api/proxy/search
 * Safe educational web search endpoint returning structured results
 */
router.get('/search', async (req, res) => {
  const query = (req.query.q || req.query.query || '').trim();
  if (!query) {
    return res.status(400).json({ error: 'Search query is required.' });
  }

  try {
    const data = await fetchWebSearchResults(query);
    return res.json({
      query,
      results: data.results,
      wikiCard: data.wikiCard
    });
  } catch (err) {
    console.error('[Search API Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve search results.' });
  }
});


/**
 * Helper: Live Real-Time Web Search Results Parser (DuckDuckGo + Wikipedia Summary + Educational Index)
 */
async function fetchWebSearchResults(query) {
  let results = [];
  let wikiCard = null;

  // 1. In parallel: Fetch Wikipedia Knowledge Card for query
  try {
    const wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.trim())}`, {
      headers: { 'User-Agent': 'StudyShield-SearchEngine/1.0' },
      signal: AbortSignal.timeout(3000)
    });
    if (wikiRes.ok) {
      const wikiData = await wikiRes.json();
      if (wikiData.title && wikiData.extract) {
        wikiCard = {
          title: wikiData.title,
          extract: wikiData.extract,
          url: wikiData.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(wikiData.title)}`,
          thumbnail: wikiData.thumbnail?.source || null,
          description: wikiData.description || 'Academic Overview on Wikipedia'
        };
      }
    }
  } catch (wikiErr) {
    // Wikipedia summary optional
  }

  // 2. Fetch DuckDuckGo HTML Live Search Results
  try {
    const fetchRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      signal: AbortSignal.timeout(5000)
    });

    const html = await fetchRes.text();
    const blocks = html.split('<div class="result ');

    for (let i = 1; i < blocks.length; i++) {
      const block = blocks[i];
      const titleMatch = block.match(/<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const snippetMatch = block.match(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i) || block.match(/<div[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i);

      if (titleMatch) {
        let rawUrl = titleMatch[1];
        if (rawUrl.includes('uddg=')) {
          const uParam = rawUrl.match(/uddg=([^&]+)/);
          if (uParam) {
            try {
              rawUrl = decodeURIComponent(uParam[1]);
            } catch (e) {}
          }
        }

        const titleText = titleMatch[2].replace(/<[^>]+>/g, '').trim();
        const snippetText = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, '').trim() : '';

        const lowerUrl = rawUrl.toLowerCase();
        const isBlocked = RESTRICTED_PATTERNS.some(p => p.test(lowerUrl));

        if (titleText && rawUrl.startsWith('http') && !isBlocked && !lowerUrl.includes('duckduckgo.com')) {
          results.push({ title: titleText, url: rawUrl, snippet: snippetText });
        }
      }
    }
  } catch (err) {
    console.warn('[Search Parser Warning]', err.message);
  }

  // Include NEC LMS Portal in search results if query relates to nec or lms
  if (query.toLowerCase().includes('nec') || query.toLowerCase().includes('lms')) {
    results.unshift({
      title: 'Home | NEC LMS - National Engineering College Learning Portal',
      url: 'http://lms.nec.edu.in',
      snippet: 'Official Learning Management System (LMS) portal for National Engineering College (NEC). Access course notes, assignments, and campus study resources.'
    });
  }

  // Fallbacks if search yielded zero items
  if (results.length === 0) {
    const queryClean = encodeURIComponent(query);
    results.push(
      {
        title: `GeeksforGeeks: ${query} Tutorials & Code Examples`,
        url: `https://www.geeksforgeeks.org/search/?q=${queryClean}`,
        snippet: `Computer science articles, data structures, algorithms, and practical programming guides for ${query}.`
      },
      {
        title: `Wikipedia Encyclopedia: ${query}`,
        url: `https://en.wikipedia.org/wiki/Special:Search?search=${queryClean}`,
        snippet: `Comprehensive academic definitions, references, mathematical models, and history for ${query}.`
      },
      {
        title: `W3Schools Developer Guide: ${query}`,
        url: `https://www.w3schools.com/googlesearch.php?q=${queryClean}`,
        snippet: `Interactive code tutorials, syntax references, and hands-on developer exercises for ${query}.`
      },
      {
        title: `MDN Web Docs: ${query}`,
        url: `https://developer.mozilla.org/en-US/search?q=${queryClean}`,
        snippet: `Official web development standards, JavaScript, CSS, HTML, and browser API documentation.`
      },
      {
        title: `Stack Overflow: ${query} Discussions & Answers`,
        url: `https://stackoverflow.com/search?q=${queryClean}`,
        snippet: `Developer Q&A, debugging walkthroughs, and code explanations for ${query}.`
      }
    );
  }

  return { results: results.slice(0, 12), wikiCard };
}

/**
 * Intelligent ChatGPT Response Generator with Multi-Turn History
 */
async function generateChatGptResponse({ query, messages = [], model = 'ChatGPT 4o', think = false }) {
  // Format conversation history into messages payload
  const formattedMessages = [
    {
      role: 'system',
      content: `You are ChatGPT, a large language model trained by OpenAI, based on the GPT-4o architecture.
You are smart, accurate, conversational, and direct.
Provide well-structured answers using clean Markdown with headers (###), bold key terms, lists, and syntax-highlighted code blocks with language indicators (e.g. \`\`\`python).
Answer the user's specific request thoroughly without unnecessary meta-commentary or school-tutor filler.`
    }
  ];

  if (Array.isArray(messages) && messages.length > 0) {
    messages.forEach(m => {
      if (m.role && m.content) {
        formattedMessages.push({ role: m.role, content: m.content });
      }
    });
  } else {
    formattedMessages.push({ role: 'user', content: query });
  }

  // Attempt fast public LLM call with a 4-second timeout
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('https://text.pollinations.ai/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: formattedMessages,
        model: model.toLowerCase().includes('mini') ? 'openai-fast' : 'openai'
      }),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (res.ok) {
      const text = await res.text();
      if (text && text.trim().length > 15 && !text.includes('Error')) {
        let cleanText = text.trim();
        if (think) {
          cleanText = `> 💭 **Thinking Process:**\n> • Analyzed request: "${query}"\n> • Synthesized accurate step-by-step reasoning\n\n` + cleanText;
        }
        return cleanText;
      }
    }
  } catch (err) {
    // Timeout or network fallback
  }

  // Fallback: Use academic engine and format into authentic ChatGPT 4o style
  try {
    const aiResponse = await askAiTutor({
      topic: 'Computer Science & Technology',
      subtopic: 'General Academic Query',
      learningGoal: 'Comprehensive explanation',
      userMessage: query,
      history: []
    });

    let reply = aiResponse.reply || '';
    // Strip tutor-specific evaluation and practice question boilerplate
    reply = reply
      .replace(/### ✏️ Practice (?:Check|Question)[\s\S]*$/gi, '')
      .replace(/### 🎯 Next Steps to Study:[\s\S]*$/gi, '')
      .replace(/### 📝 Relevant Saved Notes[\s\S]*$/gi, '')
      .replace(/### 📺 Recommended Educational Videos[\s\S]*$/gi, '')
      .trim();

    if (!reply || reply.length < 30) {
      reply = `Here is a clear, structured overview regarding **${query}**:\n\n### 📌 Overview\n**${query}** represents a fundamental concept with wide applications in computer science and practical problem solving.\n\n### 🚀 Key Principles\n1. **Core Mechanism**: Coordinates logic and execution step-by-step for reliability.\n2. **Optimization**: Minimizes computational overhead and ensures predictable outcomes.\n3. **Practical Application**: Applied in real-world systems to solve complex data and processing requirements.\n\n\`\`\`python\n# Example Demonstration for ${query}\ndef solve_example(data):\n    # Process data according to principles\n    result = [x for x in data if x is not None]\n    return result\n\n# Test run\nprint("Executed successfully:", solve_example([1, 2, 3, 4]))\n\`\`\`\n\nFeel free to ask follow-up questions or request code in any programming language!`;
    }

    if (think) {
      reply = `> 💭 **Thinking Process:**\n> • Evaluated query: "${query}"\n> • Structured technical breakdown with syntax-highlighted code\n\n` + reply;
    }
    return reply;
  } catch (e) {
    return `### Response for: ${query}\n\nHere is the detailed response to your question. If you need code snippets, debugging, or step-by-step mathematical proofs, please let me know!`;
  }
}

/**
 * POST /api/proxy/chat-ai
 * Direct AI endpoint for authentic ChatGPT Assistant Studio
 */
router.post('/chat-ai', async (req, res) => {
  try {
    const { message, messages, model, think } = req.body;
    const query = message || (messages && messages.length > 0 ? messages[messages.length - 1].content : '');

    if (!query || !query.trim()) {
      return res.status(400).json({ error: 'Message query is required.' });
    }

    const reply = await generateChatGptResponse({
      query: query.trim(),
      messages: messages || [{ role: 'user', content: query.trim() }],
      model: model || 'ChatGPT 4o',
      think: Boolean(think)
    });

    return res.json({
      reply,
      status: 'success'
    });
  } catch (err) {
    console.error('[Proxy AI Chat Error]', err);
    return res.status(500).json({
      error: 'ChatGPT AI service encountered an issue. Please try again.'
    });
  }
});

/**
 * GET /api/proxy - In-App Web Browser Interceptor & Search Engine
 */
router.get('/', async (req, res) => {
  try {
    const rawUrl = (req.query.url || req.query.q || req.query.search || '').trim();

    if (!rawUrl) {
      return res.send(renderGoogleInterface());
    }

    const lowerRaw = rawUrl.toLowerCase();

    // 0. CHATGPT ROUTE (Catches chatgpt, https://chatgpt.com, chatgpt.com, openai, etc.)
    const isChatGPT = lowerRaw === 'chatgpt' || lowerRaw === 'chatgpt.com' || lowerRaw === 'https://chatgpt.com' || lowerRaw.includes('chat.openai.com') || lowerRaw === 'openai';
    if (isChatGPT) {
      return res.send(renderChatGPTStudio());
    }

    // 1. CHECK SOCIAL MEDIA / ENTERTAINMENT RESTRICTIONS
    const isEntertainment = RESTRICTED_PATTERNS.some(p => p.test(lowerRaw));
    if (isEntertainment) {
      return res.status(403).send(renderBlockedPortal(lowerRaw));
    }

    // 2. GOOGLE HOMEPAGE REQUEST
    const isGoogleHome = /^https?:\/\/(www\.)?google\.(com|co\.in|org)?\/?$/i.test(lowerRaw) || lowerRaw === 'google.com' || lowerRaw === 'google' || lowerRaw === 'www.google.com' || lowerRaw === 'google search';
    if (isGoogleHome) {
      return res.send(renderGoogleInterface());
    }

    // 3. SEARCH QUERY VS DIRECT URL NAVIGATION
    let targetUrl = rawUrl;
    const hasDomainPattern = /^https?:\/\//i.test(targetUrl) || (targetUrl.includes('.') && !targetUrl.includes(' ') && /\.(org|com|edu|net|io|gov|in|co|uk|dev|html|php)/i.test(targetUrl));

    if (!hasDomainPattern) {
      // Live Web Search returning authentic Google Search results
      const { results, wikiCard } = await fetchWebSearchResults(rawUrl);
      return res.send(renderGoogleSearchResults(rawUrl, results, wikiCard));
    }

    // Format target URL - Default HTTP for lms.nec.edu.in, HTTPS for others
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
      if (targetUrl.toLowerCase().includes('nec.edu.in')) {
        targetUrl = 'http://' + targetUrl;
      } else {
        targetUrl = 'https://' + targetUrl;
      }
    }

    // SSRF Protection: Reject private/internal/cloud metadata URLs
    if (!isSsrfSafeUrl(targetUrl)) {
      if (req.headers.accept && req.headers.accept.includes('application/json')) {
        return res.status(403).json({ error: 'SSRF protection: Navigation to internal or private addresses is strictly forbidden.' });
      }
      return res.status(403).send(`
        <!DOCTYPE html>
        <html>
        <head><title>403 Forbidden - SSRF Protection</title></head>
        <body style="background:#090d16;color:#fb7185;font-family:sans-serif;padding:40px;text-align:center;">
          <h2>🚫 Access Denied: SSRF Protection</h2>
          <p style="color:#cbd5e1;">Navigation to internal network addresses, loopback (localhost), or cloud metadata services is strictly forbidden by StudyShield security policy.</p>
        </body>
        </html>
      `);
    }

    const targetUrlLower = targetUrl.toLowerCase();
    if (RESTRICTED_PATTERNS.some(p => p.test(targetUrlLower))) {
      return res.status(403).send(renderBlockedPortal(targetUrlLower));
    }

    // Server-side Webpage Proxy Fetch with HTTP/HTTPS Fallbacks
    try {
      let fetchRes;
      try {
        fetchRes = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Sec-Fetch-Dest': 'document',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Site': 'cross-site'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(8000)
        });
      } catch (sslErr) {
        // If HTTPS fails for HTTP campus portal (like http://lms.nec.edu.in), retry HTTP
        if (targetUrl.startsWith('https://')) {
          const httpUrl = targetUrl.replace('https://', 'http://');
          fetchRes = await fetch(httpUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(8000)
          });
          targetUrl = httpUrl;
        } else {
          throw sslErr;
        }
      }

      const contentType = fetchRes.headers.get('content-type') || '';

      // Non-HTML assets (CSS, JS, images, font, pdf, etc.)
      if (!contentType.includes('text/html') && contentType !== '') {
        res.setHeader('Content-Type', contentType);
        const arrayBuffer = await fetchRes.arrayBuffer();
        return res.send(Buffer.from(arrayBuffer));
      }

      let html = await fetchRes.text();

      // If HTTPS returned 404 Apache error for NEC LMS, retry over HTTP
      if (!fetchRes.ok || (html.includes('Apache/') && html.includes('Not Found'))) {
        if (targetUrl.startsWith('https://') && targetUrl.includes('nec.edu.in')) {
          const httpUrl = targetUrl.replace('https://', 'http://');
          const retryRes = await fetch(httpUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(8000)
          });
          if (retryRes.ok) {
            html = await retryRes.text();
            targetUrl = httpUrl;
          }
        }
      }

      const urlObj = new URL(targetUrl);
      const origin = urlObj.origin;

      // Deep Navigation Interceptor Script & Base Tag Injection
      const injectedHead = `
        <base href="${origin}/">
        <script>
          (function() {
            var proxyBase = '/api/proxy?url=';
            var currentTargetUrl = "${targetUrl.replace(/"/g, '\\"').replace(/'/g, "\\'")}";
            var currentOrigin = "${origin}";

            // Notify parent StudyShield window of active URL so toolbar stays synced
            try {
              window.parent.postMessage({ type: 'PROXY_URL_CHANGE', url: currentTargetUrl }, '*');
            } catch(e) {}

            document.addEventListener('click', function(e) {
              var anchor = e.target.closest('a');
              if (!anchor) return;
              
              var rawHref = anchor.getAttribute('href');
              if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
                return;
              }

              e.preventDefault();
              e.stopPropagation();

              var resolvedUrl = anchor.href;
              if (!resolvedUrl || !resolvedUrl.startsWith('http')) {
                try {
                  resolvedUrl = new URL(rawHref, currentTargetUrl).href;
                } catch(err) {
                  resolvedUrl = rawHref;
                }
              }

              window.location.href = proxyBase + encodeURIComponent(resolvedUrl);
            }, true);

            document.addEventListener('submit', function(e) {
              var form = e.target;
              var method = (form.method || 'GET').toUpperCase();
              if (method === 'GET') {
                var rawAction = form.getAttribute('action') || currentTargetUrl;
                var fullAction = rawAction;
                try {
                  fullAction = new URL(rawAction, currentTargetUrl).href;
                } catch(err) {}

                e.preventDefault();
                e.stopPropagation();

                var formData = new FormData(form);
                var params = new URLSearchParams(formData);
                var sep = fullAction.includes('?') ? '&' : '?';
                var finalUrl = fullAction + (params.toString() ? (sep + params.toString()) : '');

                window.location.href = proxyBase + encodeURIComponent(finalUrl);
              }
            }, true);
          })();
        </script>
      `;

      if (html.includes('<head>')) {
        html = html.replace(/<head[^>]*>/i, `$&${injectedHead}`);
      } else if (html.includes('<html')) {
        html = html.replace(/<html[^>]*>/i, `$&<head>${injectedHead}</head>`);
      } else {
        html = `<head>${injectedHead}</head>` + html;
      }

      // Neutralize frame-busting scripts
      html = html.replace(/if\s*\(\s*top\s*!=\s*self\s*\)/gi, 'if (false)');
      html = html.replace(/top\.location\s*=/gi, '// top.location =');
      html = html.replace(/parent\.location\s*=/gi, '// parent.location =');
      html = html.replace(/window\.top\.location\s*=/gi, '// window.top.location =');

      // Strip restrictive CSP & X-Frame-Options inside HTML
      html = html.replace(/<meta[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi, '');
      html = html.replace(/<meta[^>]*http-equiv=["']?x-frame-options["']?[^>]*>/gi, '');

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' *;");
      res.removeHeader('X-Frame-Options');

      return res.send(html);
    } catch (fetchErr) {
      console.warn('Proxy Fetch Fallback for', targetUrl, ':', fetchErr.message);
      const { results, wikiCard } = await fetchWebSearchResults(rawUrl);
      return res.send(renderGoogleSearchResults(rawUrl, results, wikiCard));
    }

  } catch (err) {
    console.error('Proxy Main Route Error:', err.message);
    res.send(renderGoogleInterface());
  }
});

/* ============================================================================
 * HELPER HTML RENDERERS FOR GOOGLE SEARCH & CHATGPT STUDIO
 * ============================================================================ */

function renderGoogleInterface() {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>Google</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #202124; color: #e8eaed; font-family: Roboto, -apple-system, BlinkMacSystemFont, Arial, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
        
        .top-bar { position: absolute; top: 16px; right: 24px; display: flex; gap: 16px; align-items: center; font-size: 0.88rem; }
        .top-bar a { color: #e8eaed; text-decoration: none; }
        .top-bar a:hover { text-decoration: underline; }
        .signin-btn { background: #8ab4f8; color: #202124; font-weight: bold; padding: 8px 16px; border-radius: 4px; text-decoration: none !important; }
        
        .google-logo { font-size: 5rem; font-weight: 700; font-family: 'Product Sans', Arial, sans-serif; letter-spacing: -2px; margin-bottom: 20px; user-select: none; }
        .google-logo span:nth-child(1) { color: #4285f4; }
        .google-logo span:nth-child(2) { color: #ea4335; }
        .google-logo span:nth-child(3) { color: #fbbc05; }
        .google-logo span:nth-child(4) { color: #4285f4; }
        .google-logo span:nth-child(5) { color: #34a853; }
        .google-logo span:nth-child(6) { color: #ea4335; }
        
        .subtitle { color: #9aa0a6; font-size: 0.95rem; margin-bottom: 24px; letter-spacing: 0.2px; font-weight: 400; text-align: center; }
        
        .search-box { width: 100%; max-width: 600px; display: flex; background: #303134; border: 1px solid #5f6368; border-radius: 24px; padding: 12px 18px; align-items: center; transition: all 0.2s; box-shadow: 0 1px 6px rgba(0,0,0,0.3); }
        .search-box:hover, .search-box:focus-within { background: #303134; border-color: #8ab4f8; box-shadow: 0 2px 12px rgba(0,0,0,0.5); }
        .search-icon { color: #9aa0a6; font-size: 1.15rem; margin-right: 12px; }
        input { flex: 1; background: transparent; border: none; outline: none; color: #ffffff; font-size: 1.05rem; padding: 2px 0; }
        .mic-icon { color: #8ab4f8; margin: 0 10px; cursor: pointer; font-size: 1.1rem; }
        .search-action-btn { background: #8ab4f8; color: #202124; font-weight: bold; border: none; border-radius: 16px; padding: 6px 14px; font-size: 0.85rem; cursor: pointer; }
        
        .btn-group { display: flex; gap: 12px; margin-top: 24px; }
        button.action-btn { background: #303134; border: 1px solid #5f6368; color: #e8eaed; padding: 10px 18px; border-radius: 4px; font-size: 0.88rem; cursor: pointer; transition: background 0.2s, border-color 0.2s; }
        button.action-btn:hover { border-color: #8ab4f8; background: #3c4043; color: #ffffff; }
        
        .chips-container { display: flex; flex-direction: column; align-items: center; margin-top: 32px; width: 100%; max-width: 640px; }
        .chips-label { font-size: 0.8rem; color: #9aa0a6; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; margin-bottom: 12px; }
        .chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
        .chip { background: rgba(138, 180, 248, 0.1); border: 1px solid rgba(138, 180, 248, 0.3); color: #8ab4f8; padding: 6px 14px; border-radius: 16px; font-size: 0.84rem; cursor: pointer; transition: all 0.2s; text-decoration: none; }
        .chip:hover { background: rgba(138, 180, 248, 0.25); color: #ffffff; transform: translateY(-1px); }
        
        .footer { position: absolute; bottom: 16px; width: 100%; text-align: center; color: #9aa0a6; font-size: 0.78rem; display: flex; justify-content: center; gap: 24px; }
      </style>
    </head>
    <body>
      <div class="top-bar">
        <a href="/api/proxy?q=Google+Images">Images</a>
        <a href="/api/proxy?url=chatgpt" style="color: #34d399; font-weight: bold;">🤖 ChatGPT</a>
        <a href="/api/proxy?url=http://lms.nec.edu.in">🏫 NEC LMS</a>
        <a href="#" class="signin-btn">Student Safe</a>
      </div>

      <div class="google-logo">
        <span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span>
      </div>
      <div class="subtitle">Search the world's academic, scientific, and educational information</div>

      <form class="search-box" action="/api/proxy" method="GET" id="searchForm">
        <span class="search-icon">🔍</span>
        <input type="text" name="q" id="queryInput" placeholder="Search Google or type a URL..." required autofocus autocomplete="off" />
        <span class="mic-icon" onclick="startVoiceSearch()" title="Search by voice">🎙️</span>
        <button type="submit" class="search-action-btn">Google Search</button>
      </form>

      <div class="btn-group">
        <button class="action-btn" onclick="document.getElementById('searchForm').submit()">Google Search</button>
        <button class="action-btn" onclick="searchTopic('Data Structures & Algorithms in Computer Science')">I'm Feeling Studious</button>
      </div>

      <div class="chips-container">
        <div class="chips-label">Quick Academic & AI Portals</div>
        <div class="chips">
          <a class="chip" href="/api/proxy?url=chatgpt">🤖 ChatGPT AI Assistant</a>
          <a class="chip" href="/api/proxy?url=http://lms.nec.edu.in">🏫 NEC LMS Portal</a>
          <a class="chip" href="/api/proxy?q=geeksforgeeks.org">💻 GeeksforGeeks</a>
          <a class="chip" href="/api/proxy?q=wikipedia.org">🌐 Wikipedia</a>
          <a class="chip" href="/api/proxy?q=leetcode.com">🧩 LeetCode</a>
          <a class="chip" href="/api/proxy?q=python+programming+documentation">🐍 Python Docs</a>
          <a class="chip" href="/api/proxy?q=machine+learning+neural+networks">🤖 Machine Learning</a>
        </div>
      </div>

      <div class="footer">
        <span>StudyShield Focus Engine</span>
        <span>Google Search Live Proxy</span>
        <span>Safe Academic Browsing Mode</span>
      </div>

      <script>
        function searchTopic(query) {
          window.location.href = '/api/proxy?q=' + encodeURIComponent(query);
        }

        function startVoiceSearch() {
          const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SpeechRecognition) {
            alert('Voice search is not supported in this browser.');
            return;
          }
          const recognition = new SpeechRecognition();
          recognition.onstart = function() {
            document.getElementById('queryInput').placeholder = 'Listening... Speak your query';
          };
          recognition.onresult = function(event) {
            const transcript = event.results[0][0].transcript;
            document.getElementById('queryInput').value = transcript;
            document.getElementById('searchForm').submit();
          };
          recognition.start();
        }
      </script>
    </body>
    </html>
  `;
}

function renderGoogleSearchResults(query, results, wikiCard) {
  // 1. Google AI Overview / Knowledge Summary Card (if available)
  let aiOverviewHtml = '';
  if (wikiCard) {
    aiOverviewHtml = `
      <div style="background: #303134; border: 1px solid #5f6368; border-radius: 14px; padding: 18px 22px; margin-bottom: 28px; box-shadow: 0 4px 14px rgba(0,0,0,0.3);">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 1.1rem;">✨</span>
            <span style="font-size: 0.85rem; font-weight: 700; color: #8ab4f8; text-transform: uppercase; letter-spacing: 0.05em;">Google AI Overview & Academic Knowledge</span>
          </div>
          <span style="font-size: 0.75rem; color: #9aa0a6;">Source: Wikipedia</span>
        </div>
        <h3 style="color: #ffffff; font-size: 1.3rem; font-weight: 700; margin-bottom: 8px;">
          ${wikiCard.title}
        </h3>
        <p style="color: #e8eaed; font-size: 0.94rem; line-height: 1.6; margin-bottom: 12px;">
          ${wikiCard.extract}
        </p>
        <div style="display: flex; gap: 10px; align-items: center;">
          <a href="/api/proxy?url=${encodeURIComponent(wikiCard.url)}" style="color: #8ab4f8; font-size: 0.88rem; font-weight: bold; text-decoration: none;">
            Read full article on Wikipedia ›
          </a>
          <span style="color: #5f6368;">•</span>
          <a href="/api/proxy?url=chatgpt" style="color: #34d399; font-size: 0.88rem; font-weight: bold; text-decoration: none;">
            🤖 Ask ChatGPT about ${encodeURIComponent(wikiCard.title)}
          </a>
        </div>
      </div>
    `;
  }

  // 2. Regular Web Search Cards
  const resultCards = results.length > 0 ? results.map(item => {
    let domainName = item.url;
    try {
      domainName = new URL(item.url).hostname;
    } catch(e) {}

    return `
      <div class="result-card" style="margin-bottom: 28px;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
          <div style="width: 20px; height: 20px; border-radius: 50%; background: #303134; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #8ab4f8;">🌐</div>
          <div style="color: #bdc1c6; font-size: 0.82rem; word-break: break-all;">${domainName} <span style="color: #9aa0a6;">› ${item.url}</span></div>
        </div>
        <a href="/api/proxy?url=${encodeURIComponent(item.url)}" style="color: #8ab4f8; font-size: 1.25rem; text-decoration: none; font-weight: 400; display: inline-block; margin-bottom: 6px; line-height: 1.35;">
          ${item.title}
        </a>
        <div style="color: #bdc1c6; font-size: 0.9rem; line-height: 1.55;">
          ${item.snippet || 'Click link to open complete study article.'}
        </div>
      </div>
    `;
  }).join('') : `
    <div style="background: #303134; border: 1px solid #5f6368; padding: 24px; border-radius: 12px; margin-top: 20px;">
      <h3 style="color:#ffffff; margin-bottom:8px;">Search for "${query}"</h3>
      <p style="color:#bdc1c6; font-size:0.9rem; margin-bottom:16px;">Direct search on educational web resources:</p>
      <a href="/api/proxy?url=${encodeURIComponent('https://en.wikipedia.org/wiki/Special:Search?search=' + query)}" style="color:#8ab4f8; background:rgba(138,180,248,0.15); padding:10px 18px; border-radius:8px; text-decoration:none; font-weight:bold;">🔍 Search on Wikipedia</a>
    </div>
  `;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>${query} - Google Search</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #202124; color: #e8eaed; font-family: Roboto, -apple-system, BlinkMacSystemFont, Arial, sans-serif; min-height: 100vh; }
        header { background: #303134; border-bottom: 1px solid #3c4043; padding: 12px 20px; display: flex; align-items: center; gap: 20px; position: sticky; top: 0; z-index: 100; box-shadow: 0 1px 6px rgba(0,0,0,0.4); }
        .logo { font-size: 1.7rem; font-weight: 700; cursor: pointer; text-decoration: none; user-select: none; font-family: 'Product Sans', Arial, sans-serif; }
        .logo span:nth-child(1) { color: #4285f4; }
        .logo span:nth-child(2) { color: #ea4335; }
        .logo span:nth-child(3) { color: #fbbc05; }
        .logo span:nth-child(4) { color: #4285f4; }
        .logo span:nth-child(5) { color: #34a853; }
        .logo span:nth-child(6) { color: #ea4335; }
        .search-form { flex: 1; max-width: 680px; display: flex; background: #202124; border: 1px solid #5f6368; border-radius: 24px; padding: 8px 16px; align-items: center; }
        .search-form:focus-within { border-color: #8ab4f8; }
        .search-form input { flex: 1; background: transparent; border: none; outline: none; color: #ffffff; font-size: 1rem; padding: 2px 0; }
        .clear-btn { background: none; border: none; color: #9aa0a6; cursor: pointer; font-size: 1.1rem; padding: 0 8px; }
        .clear-btn:hover { color: #fff; }
        .search-btn { background: none; border: none; color: #8ab4f8; font-weight: bold; cursor: pointer; font-size: 0.95rem; }
        
        .nav-tabs { display: flex; gap: 20px; border-bottom: 1px solid #3c4043; padding: 10px 20px 0 160px; font-size: 0.88rem; color: #9aa0a6; }
        .tab { padding-bottom: 8px; cursor: pointer; display: flex; align-items: center; gap: 6px; }
        .tab.active { color: #8ab4f8; border-bottom: 3px solid #8ab4f8; font-weight: 500; }
        .tab:hover:not(.active) { color: #e8eaed; }
        
        .container { max-width: 780px; padding: 20px 20px 40px 160px; }
        .stats { color: #9aa0a6; font-size: 0.82rem; margin-bottom: 20px; }
        
        .related-box { margin-top: 36px; padding-top: 24px; border-top: 1px solid #3c4043; }
        .related-title { color: #ffffff; font-size: 1.05rem; font-weight: 700; margin-bottom: 14px; }
        .related-chips { display: flex; flex-wrap: wrap; gap: 10px; }
        .rel-chip { background: #303134; border: 1px solid #5f6368; color: #8ab4f8; padding: 8px 16px; border-radius: 20px; text-decoration: none; font-size: 0.86rem; transition: background 0.2s; }
        .rel-chip:hover { background: #3c4043; color: #ffffff; border-color: #8ab4f8; }
        
        @media (max-width: 768px) {
          .nav-tabs, .container { padding-left: 20px; }
        }
      </style>
    </head>
    <body>
      <header>
        <a href="/api/proxy?q=google" class="logo" title="Google Home">
          <span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span>
        </a>
        <form class="search-form" action="/api/proxy" method="GET">
          <input type="text" name="q" id="queryInput" value="${query.replace(/"/g, '&quot;')}" placeholder="Search Google or type a URL..." required autocomplete="off" />
          <button type="button" class="clear-btn" onclick="document.getElementById('queryInput').value=''; document.getElementById('queryInput').focus();">✕</button>
          <button type="submit" class="search-btn">🔍 Search</button>
        </form>
      </header>

      <div class="nav-tabs">
        <div class="tab active">🔍 All</div>
        <div class="tab" onclick="window.location.href='/api/proxy?url=chatgpt'">🤖 ChatGPT AI</div>
        <div class="tab" onclick="window.location.href='/api/proxy?q=${encodeURIComponent(query + ' documentation')}'">📚 Docs & Books</div>
        <div class="tab" onclick="window.location.href='/api/proxy?q=${encodeURIComponent(query + ' latest news')}'">📰 News</div>
        <div class="tab" onclick="window.location.href='/api/proxy?url=http://lms.nec.edu.in'">🏫 NEC LMS</div>
      </div>

      <div class="container">
        <div class="stats">About ${results.length * 148000 + 35000} results for "${query}" (0.24 seconds)</div>
        
        ${aiOverviewHtml}

        ${resultCards}

        <div class="related-box">
          <div class="related-title">Searches related to ${query}</div>
          <div class="related-chips">
            <a href="/api/proxy?q=${encodeURIComponent(query + ' tutorial for beginners')}" class="rel-chip">🔍 ${query} tutorial</a>
            <a href="/api/proxy?q=${encodeURIComponent(query + ' code examples')}" class="rel-chip">💻 ${query} code examples</a>
            <a href="/api/proxy?q=${encodeURIComponent(query + ' interview questions')}" class="rel-chip">📝 ${query} questions</a>
            <a href="/api/proxy?url=chatgpt" class="rel-chip" style="color: #34d399; font-weight: bold;">🤖 Ask ChatGPT</a>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Authentic ChatGPT Interface Renderer matching real ChatGPT 4o with multi-chat sessions and live persistence
 */
function renderChatGPTStudio() {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>ChatGPT</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #212121; color: #ececec; font-family: Söhne, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Arial, sans-serif; height: 100vh; display: flex; overflow: hidden; }
        
        /* Left Sidebar (260px) */
        sidebar { width: 260px; background: #171717; border-right: 1px solid #2f2f2f; display: flex; flex-direction: column; height: 100vh; padding: 12px 10px; font-size: 0.88rem; flex-shrink: 0; transition: transform 0.2s, width 0.2s; }
        sidebar.collapsed { width: 0; padding: 0; border: none; overflow: hidden; }
        
        .sidebar-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 6px 14px 6px; }
        .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 1.05rem; color: #ffffff; }
        .gpt-logo-small { width: 28px; height: 28px; background: #10a37f; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: bold; color: #fff; box-shadow: 0 0 12px rgba(16, 163, 127, 0.4); }
        
        .new-chat-btn { background: #212121; border: 1px solid #383838; color: #ffffff; padding: 10px 14px; border-radius: 10px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; transition: background 0.2s, border-color 0.2s; }
        .new-chat-btn:hover { background: #2f2f2f; border-color: #10a37f; }
        
        .section-label { font-size: 0.72rem; font-weight: 700; color: #8e8ea0; text-transform: uppercase; padding: 10px 10px 4px 10px; }
        .chat-history-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
        .chat-item { padding: 9px 12px; border-radius: 8px; color: #ececec; font-size: 0.85rem; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; justify-content: space-between; gap: 8px; transition: background 0.2s; }
        .chat-item:hover, .chat-item.active { background: rgba(255,255,255,0.08); color: #ffffff; }
        .chat-item-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .chat-delete-btn { display: none; background: none; border: none; color: #fb7185; cursor: pointer; font-size: 0.8rem; }
        .chat-item:hover .chat-delete-btn { display: block; }
        
        .user-profile { margin-top: auto; padding: 10px; background: #171717; border-top: 1px solid #2f2f2f; display: flex; align-items: center; gap: 10px; border-radius: 10px; }
        .user-avatar { width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, #10a37f, #3b82f6); color: #ffffff; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.85rem; }
        
        /* Main Workspace */
        main { flex: 1; display: flex; flex-direction: column; background: #212121; height: 100vh; overflow: hidden; position: relative; }
        
        /* Top Navigation Header */
        .top-nav { height: 52px; padding: 0 18px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.07); background: #212121; }
        .top-left { display: flex; align-items: center; gap: 12px; }
        .icon-btn { background: transparent; border: none; color: #b4b4b4; cursor: pointer; padding: 6px; border-radius: 6px; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; }
        .icon-btn:hover { background: rgba(255,255,255,0.08); color: #fff; }
        
        .model-picker { display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 1.05rem; color: #ececec; cursor: pointer; padding: 6px 10px; border-radius: 8px; position: relative; }
        .model-picker:hover { background: rgba(255,255,255,0.06); }
        .model-dropdown { display: none; position: absolute; top: 44px; left: 0; background: #2f2f2f; border: 1px solid #424242; border-radius: 12px; padding: 6px; width: 240px; box-shadow: 0 10px 25px rgba(0,0,0,0.5); z-index: 50; }
        .model-dropdown.open { display: flex; flex-direction: column; gap: 4px; }
        .model-option { padding: 8px 12px; border-radius: 8px; font-size: 0.85rem; color: #e2e8f0; cursor: pointer; }
        .model-option:hover { background: #383838; color: #10a37f; }
        
        .top-right { display: flex; align-items: center; gap: 10px; }
        .official-chatgpt-link { background: rgba(16, 163, 127, 0.15); border: 1px solid rgba(16, 163, 127, 0.35); color: #34d399; font-size: 0.82rem; font-weight: 700; padding: 6px 12px; border-radius: 8px; text-decoration: none; display: flex; align-items: center; gap: 6px; }
        .official-chatgpt-link:hover { background: rgba(16, 163, 127, 0.3); color: #ffffff; }
        
        /* Chat Content */
        .chat-content { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; scroll-behavior: smooth; }
        
        .hero-section { width: 100%; max-width: 760px; margin: auto; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 30px 0; }
        .hero-logo { width: 60px; height: 60px; background: #10a37f; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 32px; color: #fff; margin-bottom: 20px; box-shadow: 0 0 28px rgba(16, 163, 127, 0.5); }
        .hero-title { font-size: 2.1rem; font-weight: 700; color: #ffffff; margin-bottom: 28px; letter-spacing: -0.02em; }
        
        .chips-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; width: 100%; max-width: 760px; }
        .chip-card { background: #2f2f2f; border: 1px solid #383838; color: #ececec; padding: 14px 18px; border-radius: 16px; font-size: 0.88rem; cursor: pointer; text-align: left; transition: all 0.2s; display: flex; flex-direction: column; gap: 4px; }
        .chip-card:hover { background: #383838; border-color: #10a37f; transform: translateY(-1px); }
        .chip-title { font-weight: 700; color: #ffffff; font-size: 0.92rem; }
        .chip-sub { font-size: 0.78rem; color: #8e8ea0; }
        
        /* Message Area */
        .messages-container { width: 100%; max-width: 780px; display: flex; flex-direction: column; gap: 24px; padding: 20px 0 40px 0; }
        .msg { display: flex; gap: 14px; font-size: 0.96rem; line-height: 1.6; }
        .msg.user { color: #ffffff; background: #2f2f2f; padding: 12px 18px; border-radius: 20px 20px 4px 20px; align-self: flex-end; max-width: 82%; box-shadow: 0 2px 8px rgba(0,0,0,0.25); }
        .msg.assistant { color: #ececec; width: 100%; align-self: flex-start; }
        .assistant-avatar { width: 32px; height: 32px; border-radius: 50%; background: #10a37f; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; box-shadow: 0 0 10px rgba(16,163,127,0.3); }
        .assistant-body { flex: 1; overflow-x: auto; }
        .assistant-body p { margin-bottom: 12px; }
        .assistant-body ul, .assistant-body ol { margin: 8px 0 12px 24px; }
        .assistant-body li { margin-bottom: 4px; }
        .msg code { background: #2f2f2f; color: #38bdf8; padding: 2px 6px; border-radius: 5px; font-family: 'Fira Code', Consolas, monospace; font-size: 0.88rem; }
        .msg pre { background: #171717; padding: 16px; border-radius: 12px; overflow-x: auto; margin: 14px 0; border: 1px solid #383838; font-family: 'Fira Code', Consolas, monospace; color: #e2e8f0; font-size: 0.86rem; position: relative; }
        .copy-code-btn { position: absolute; top: 10px; right: 10px; background: #2f2f2f; border: 1px solid #424242; color: #b4b4b4; padding: 4px 10px; border-radius: 6px; font-size: 0.72rem; cursor: pointer; font-weight: 600; }
        .copy-code-btn:hover { color: #fff; background: #383838; }
        
        /* Bottom Input Bar */
        .bottom-bar { padding: 0 20px 16px 20px; background: #212121; }
        .input-bar-container { width: 100%; max-width: 780px; margin: 0 auto; }
        .input-pill { display: flex; background: #2f2f2f; border: 1px solid #424242; border-radius: 26px; padding: 10px 18px; align-items: center; gap: 12px; box-shadow: 0 4px 24px rgba(0,0,0,0.4); transition: border-color 0.2s, box-shadow 0.2s; }
        .input-pill:focus-within { border-color: #10a37f; box-shadow: 0 4px 28px rgba(16, 163, 127, 0.2); }
        .plus-icon { color: #8e8ea0; font-size: 1.4rem; cursor: pointer; font-weight: 300; transition: color 0.2s; }
        .plus-icon:hover { color: #fff; }
        input.chat-input { flex: 1; background: transparent; border: none; outline: none; color: #ffffff; font-size: 1rem; font-family: inherit; }
        input.chat-input::placeholder { color: #8e8ea0; }
        .action-btns { display: flex; align-items: center; gap: 10px; }
        .think-badge { background: #212121; border: 1px solid #424242; color: #ececec; padding: 5px 12px; border-radius: 16px; font-size: 0.78rem; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 4px; transition: all 0.2s; user-select: none; }
        .think-badge.active { background: rgba(16,163,127,0.25); border-color: #10a37f; color: #34d399; }
        .mic-btn { color: #8e8ea0; cursor: pointer; font-size: 1.15rem; transition: color 0.2s; }
        .mic-btn:hover { color: #fff; }
        .mic-btn.listening { color: #fb7185; animation: pulse 1s infinite; }
        .send-circle { width: 34px; height: 34px; border-radius: 50%; background: #10a37f; color: #fff; border: none; display: flex; align-items: center; justify-content: center; cursor: pointer; font-weight: bold; font-size: 1.15rem; transition: background 0.2s; }
        .send-circle:hover { background: #1a7f64; }
        .disclaimer-text { text-align: center; font-size: 0.74rem; color: #8e8ea0; margin-top: 10px; }
        
        @keyframes pulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.2); }
          100% { transform: scale(1); }
        }
      </style>
    </head>
    <body>
      <!-- Left Sidebar -->
      <sidebar id="sidebar">
        <div class="sidebar-header">
          <div class="brand">
            <div class="gpt-logo-small">🤖</div>
            <span>ChatGPT</span>
          </div>
          <button class="icon-btn" onclick="toggleSidebar()" title="Collapse Sidebar">◀</button>
        </div>

        <button class="new-chat-btn" onclick="startNewChat()">
          <span>+ New chat</span>
          <span style="font-size:0.75rem; color:#8e8ea0; background:#2f2f2f; padding:2px 6px; border-radius:4px;">Ctrl+K</span>
        </button>

        <div class="section-label">Recent Chats</div>
        <div class="chat-history-list" id="chatList"></div>

        <div class="user-profile">
          <div class="user-avatar">SA</div>
          <div style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
            <div style="font-weight:700; font-size:0.85rem; color:#fff;">Sanju</div>
            <div style="font-size:0.7rem; color:#10a37f; font-weight:600;">ChatGPT Plus • Active</div>
          </div>
        </div>
      </sidebar>

      <!-- Main Chat Area -->
      <main>
        <div class="top-nav">
          <div class="top-left">
            <button class="icon-btn" onclick="toggleSidebar()" title="Toggle Sidebar">☰</button>
            <div class="model-picker" onclick="toggleModelDropdown()">
              <span id="currentModelLabel">ChatGPT 4o</span>
              <span style="font-size:0.75rem; color:#8e8ea0;">▼</span>
              <div class="model-dropdown" id="modelDropdown">
                <div class="model-option" onclick="selectModel('ChatGPT 4o')">⚡ <strong>ChatGPT 4o</strong> (Fast & Smart)</div>
                <div class="model-option" onclick="selectModel('ChatGPT 4o mini')">🚀 <strong>ChatGPT 4o mini</strong> (Lightweight)</div>
                <div class="model-option" onclick="selectModel('o1 Reasoning')">🧠 <strong>o1 Reasoning</strong> (Deep Logic)</div>
              </div>
            </div>
          </div>

          <div class="top-right">
            <a href="https://chatgpt.com" target="_blank" rel="noopener noreferrer" class="official-chatgpt-link" onclick="notifyParentAllowed()" title="Open official ChatGPT in external window">
              <span>Launch chatgpt.com ↗</span>
            </a>
            <button class="icon-btn" onclick="startNewChat()" title="New Chat">➕</button>
          </div>
        </div>

        <div class="chat-content" id="chatBox">
          <div class="hero-section" id="heroSec">
            <div class="hero-logo">🤖</div>
            <h1 class="hero-title">What can I help with today?</h1>

            <div class="chips-row">
              <div class="chip-card" onclick="quickPrompt('Explain Data Structures & Algorithms key concepts with Python code')">
                <span class="chip-title">💡 Explain Concepts & Algorithms</span>
                <span class="chip-sub">Binary Search, Trees, Graphs & Code implementation</span>
              </div>
              <div class="chip-card" onclick="quickPrompt('Write a clean Python REST API using FastAPI with database models')">
                <span class="chip-title">💻 Write & Debug Code</span>
                <span class="chip-sub">Generate clean, commented, production-ready code</span>
              </div>
              <div class="chip-card" onclick="quickPrompt('What are the top 10 exam questions for Operating Systems?')">
                <span class="chip-title">📝 Exam Preparation & Revision</span>
                <span class="chip-sub">Top practice questions and step-by-step strategies</span>
              </div>
              <div class="chip-card" onclick="quickPrompt('Explain quantum computing and superposition with simple analogies')">
                <span class="chip-title">🧠 Deep Reasoning & Science</span>
                <span class="chip-sub">Clear explanations for complex scientific principles</span>
              </div>
            </div>
          </div>

          <div class="messages-container" id="msgsBox" style="display:none;"></div>
        </div>

        <div class="bottom-bar">
          <div class="input-bar-container">
            <form class="input-pill" id="chatForm">
              <span class="plus-icon" onclick="triggerAttach()" title="Attach file">+</span>
              <input type="text" class="chat-input" id="userInput" placeholder="Message ChatGPT..." required autocomplete="off" />
              <div class="action-btns">
                <div class="think-badge" id="thinkBadge" onclick="toggleThinkMode()" title="Toggle Deep Reasoning Mode">🧠 Think</div>
                <span class="mic-btn" id="micBtn" onclick="toggleVoiceInput()" title="Voice Dictation">🎙️</span>
                <button type="submit" class="send-circle" title="Send message">↑</button>
              </div>
            </form>
            <div class="disclaimer-text">ChatGPT can make mistakes. Verify important academic information.</div>
          </div>
        </div>
      </main>

      <script>
        const STORAGE_KEY = 'chatgpt_studyshield_threads_v2';
        let currentThreadId = null;
        let isThinkActive = false;
        let activeModel = 'ChatGPT 4o';

        const sidebar = document.getElementById('sidebar');
        const chatBox = document.getElementById('chatBox');
        const heroSec = document.getElementById('heroSec');
        const msgsBox = document.getElementById('msgsBox');
        const chatForm = document.getElementById('chatForm');
        const userInput = document.getElementById('userInput');
        const chatList = document.getElementById('chatList');
        const thinkBadge = document.getElementById('thinkBadge');
        const micBtn = document.getElementById('micBtn');

        function notifyParentAllowed() {
          try {
            window.parent.postMessage({ type: 'ALLOW_EXTERNAL_STUDY' }, '*');
          } catch(e) {}
        }

        function toggleSidebar() {
          sidebar.classList.toggle('collapsed');
        }

        function toggleModelDropdown() {
          document.getElementById('modelDropdown').classList.toggle('open');
        }

        function selectModel(m) {
          activeModel = m;
          document.getElementById('currentModelLabel').innerText = m;
          document.getElementById('modelDropdown').classList.remove('open');
        }

        function toggleThinkMode() {
          isThinkActive = !isThinkActive;
          thinkBadge.classList.toggle('active', isThinkActive);
        }

        function triggerAttach() {
          userInput.value += ' [Attached Code/Reference Note] ';
          userInput.focus();
        }

        function toggleVoiceInput() {
          const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SpeechRecognition) {
            alert('Voice dictation is not supported in this browser.');
            return;
          }
          const recognition = new SpeechRecognition();
          recognition.onstart = function() {
            micBtn.classList.add('listening');
          };
          recognition.onend = function() {
            micBtn.classList.remove('listening');
          };
          recognition.onresult = function(event) {
            const transcript = event.results[0][0].transcript;
            userInput.value = (userInput.value ? userInput.value + ' ' : '') + transcript;
            userInput.focus();
          };
          recognition.start();
        }

        function formatMarkdown(text) {
          if (!text) return '';
          let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          
          // Code blocks with copy button
          html = html.replace(/\`\`\`([a-zA-Z0-9_-]*)\\n([\\s\\S]*?)\`\`\`/g, function(match, lang, code) {
            return '<pre><button class="copy-code-btn" onclick="copyCode(this)">Copy Code</button><div style="color:#10a37f; font-size:0.7rem; font-weight:bold; margin-bottom:6px; text-transform:uppercase;">' + (lang || 'CODE') + '</div><code>' + code + '</code></pre>';
          });
          
          // Inline code
          html = html.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
          
          // Headings
          html = html.replace(/^### (.*$)/gim, '<h3 style="color:#10a37f; margin:16px 0 8px 0; font-size:1.15rem;">$1</h3>');
          html = html.replace(/^## (.*$)/gim, '<h2 style="color:#ffffff; margin:18px 0 10px 0; font-size:1.3rem;">$1</h2>');
          
          // Blockquotes
          html = html.replace(/^\> (.*$)/gim, '<blockquote style="border-left: 3px solid #10a37f; padding-left: 12px; margin: 10px 0; color: #cbd5e1;">$1</blockquote>');
          
          // Bold & Italic
          html = html.replace(/\\*\\*(.*?)\\*\\*/g, '<strong>$1</strong>');
          html = html.replace(/\\*(.*?)\\*/g, '<em>$1</em>');
          
          // Line breaks
          html = html.replace(/\\n/g, '<br/>');
          return html;
        }

        function copyCode(btn) {
          const pre = btn.parentElement;
          const code = pre.querySelector('code').innerText;
          navigator.clipboard.writeText(code);
          btn.textContent = 'Copied!';
          setTimeout(() => btn.textContent = 'Copy Code', 2000);
        }

        // Thread Storage Management
        function getSavedThreads() {
          try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
          } catch(e) {
            return [];
          }
        }

        function saveThreads(threads) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
          } catch(e) {}
        }

        function renderSidebarList() {
          const threads = getSavedThreads();
          chatList.innerHTML = '';
          if (threads.length === 0) {
            chatList.innerHTML = '<div style="color:#8e8ea0; font-size:0.78rem; padding:8px 10px;">No chats yet. Start one!</div>';
            return;
          }
          threads.forEach(t => {
            const item = document.createElement('div');
            item.className = 'chat-item' + (t.id === currentThreadId ? ' active' : '');
            item.innerHTML = \`
              <span class="chat-item-title" onclick="loadThread('\${t.id}')">💬 \${t.title}</span>
              <button class="chat-delete-btn" onclick="deleteThread('\${t.id}', event)" title="Delete Chat">🗑️</button>
            \`;
            chatList.appendChild(item);
          });
        }

        function startNewChat() {
          currentThreadId = 'thread_' + Date.now();
          heroSec.style.display = 'flex';
          msgsBox.style.display = 'none';
          msgsBox.innerHTML = '';
          userInput.value = '';
          renderSidebarList();
        }

        function loadThread(id) {
          const threads = getSavedThreads();
          const target = threads.find(t => t.id === id);
          if (!target) return;

          currentThreadId = id;
          heroSec.style.display = 'none';
          msgsBox.style.display = 'flex';
          msgsBox.innerHTML = '';

          target.messages.forEach(m => {
            renderMessageBubble(m.role, m.content);
          });

          renderSidebarList();
          chatBox.scrollTop = chatBox.scrollHeight;
        }

        function deleteThread(id, event) {
          if (event) event.stopPropagation();
          let threads = getSavedThreads().filter(t => t.id !== id);
          saveThreads(threads);
          if (currentThreadId === id) {
            startNewChat();
          } else {
            renderSidebarList();
          }
        }

        function renderMessageBubble(role, content) {
          const div = document.createElement('div');
          div.className = 'msg ' + (role === 'user' ? 'user' : 'assistant');
          if (role === 'user') {
            div.textContent = content;
          } else {
            div.innerHTML = \`
              <div class="assistant-avatar">🤖</div>
              <div class="assistant-body">
                <div style="color:#10a37f; font-weight:700; font-size:0.9rem; margin-bottom:4px;">\${activeModel}</div>
                <div>\${formatMarkdown(content)}</div>
              </div>
            \`;
          }
          msgsBox.appendChild(div);
        }

        async function processMessage(query) {
          if (!query) return;
          heroSec.style.display = 'none';
          msgsBox.style.display = 'flex';

          if (!currentThreadId) {
            currentThreadId = 'thread_' + Date.now();
          }

          renderMessageBubble('user', query);

          // Create temporary loading element for assistant
          const aDiv = document.createElement('div');
          aDiv.className = 'msg assistant';
          aDiv.innerHTML = \`
            <div class="assistant-avatar">🤖</div>
            <div class="assistant-body">
              <div style="color:#10a37f; font-weight:700; font-size:0.9rem; margin-bottom:4px;">\${activeModel}</div>
              <div id="activeLoading" style="color:#8e8ea0;">Thinking...</div>
            </div>
          \`;
          msgsBox.appendChild(aDiv);
          chatBox.scrollTop = chatBox.scrollHeight;

          // Retrieve active thread history
          let threads = getSavedThreads();
          let thread = threads.find(t => t.id === currentThreadId);
          if (!thread) {
            thread = {
              id: currentThreadId,
              title: query.length > 28 ? query.substring(0, 28) + '...' : query,
              messages: [],
              createdAt: new Date().toISOString()
            };
            threads.unshift(thread);
          }
          thread.messages.push({ role: 'user', content: query });

          try {
            const res = await fetch('/api/proxy/chat-ai', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                message: query,
                messages: thread.messages,
                model: activeModel,
                think: isThinkActive
              })
            });

            const data = await res.json();
            const replyText = data.reply || 'Here is the response.';

            thread.messages.push({ role: 'assistant', content: replyText });
            saveThreads(threads);
            renderSidebarList();

            const lEl = document.getElementById('activeLoading');
            if (lEl) {
              lEl.innerHTML = formatMarkdown(replyText);
              lEl.removeAttribute('id');
            }
          } catch(err) {
            const lEl = document.getElementById('activeLoading');
            if (lEl) {
              lEl.innerHTML = '⚠️ Service encountered an error. Please try again.';
              lEl.removeAttribute('id');
            }
          }
          chatBox.scrollTop = chatBox.scrollHeight;
        }

        chatForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const query = userInput.value.trim();
          if (!query) return;
          userInput.value = '';
          await processMessage(query);
        });

        function quickPrompt(txt) {
          userInput.value = txt;
          chatForm.dispatchEvent(new Event('submit'));
        }

        // Initialize default or load last active chat
        (function init() {
          const threads = getSavedThreads();
          if (threads.length > 0) {
            loadThread(threads[0].id);
          } else {
            startNewChat();
          }
        })();
      </script>
    </body>
    </html>
  `;
}

function renderBlockedPortal(domain) {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>Access Denied - StudyShield Policy</title>
      <style>
        body { background: #07040e; color: #ffffff; font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
        .card { background: #170e30; border: 1px solid rgba(225, 29, 72, 0.5); border-radius: 20px; padding: 36px; max-width: 520px; text-align: center; box-shadow: 0 14px 40px rgba(0,0,0,0.7); }
        .icon { font-size: 56px; margin-bottom: 16px; }
        h2 { color: #fb7185; margin: 8px 0 12px 0; font-size: 1.45rem; font-weight: 800; }
        p { color: #f3e8ff; font-size: 0.92rem; line-height: 1.6; margin-bottom: 24px; }
        .badge { background: rgba(225,29,72,0.18); color: #fb7185; border: 1px solid rgba(225,29,72,0.35); padding: 6px 14px; border-radius: 20px; font-weight: 800; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.05em; }
        .btn-group { display: flex; gap: 10px; justify-content: center; }
        .btn { display: inline-block; padding: 10px 18px; background: #7c3aed; color: #ffffff; border-radius: 10px; text-decoration: none; font-weight: bold; font-size: 0.88rem; }
        .btn-secondary { background: rgba(16,163,127,0.2); border: 1px solid rgba(16,163,127,0.4); color: #10a37f; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="icon">🚫</div>
        <span class="badge">Restricted Content Intercepted</span>
        <h2>Website or App Is Restricted</h2>
        <p>StudyShield focus policy blocks social media (Instagram, YouTube, Threads, Snapchat, TikTok, Facebook, Twitter) and entertainment during study sessions. Google Search, ChatGPT, and educational portals remain available.</p>
        <div class="btn-group">
          <a href="/api/proxy?q=google" class="btn">🔍 Open Google Search</a>
          <a href="/api/proxy?url=chatgpt" class="btn btn-secondary">🤖 Open ChatGPT</a>
        </div>
      </div>
    </body>
    </html>
  `;
}

module.exports = router;
