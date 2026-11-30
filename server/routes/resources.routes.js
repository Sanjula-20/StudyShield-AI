const express = require('express');
const { load } = require('cheerio/slim');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
const STOP_WORDS = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'with']);

const READER_HOSTS = new Set(['geeksforgeeks.org', 'www.geeksforgeeks.org', 'practice.geeksforgeeks.org']);
const DSA_GUIDE = {
  title: 'DSA Tutorial',
  url: 'https://www.geeksforgeeks.org/dsa/introduction-to-dsa/'
};

function readerUrl(value) {
  try {
    const url = new URL(value);
    if (READER_HOSTS.has(url.hostname) && url.protocol === 'https:' && !url.port && !url.username && !url.password) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}

function readRssField(item, name) {
  const value = item.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>'))?.[1] || '';
  return value.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
    .replace(/&(amp|lt|gt|quot|apos|#39|#x27);/g, (_, entity) => ({
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'"
    })[entity])
    .replace(/<[^>]*>/g, '').trim();
}

async function searchArticles(query) {
  const url = new URL('https://www.bing.com/search');
  url.search = new URLSearchParams({ format: 'rss', q: query }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw new Error('Search provider returned HTTP ' + response.status);

  const rss = await response.text();
  if (!/<rss\b/i.test(rss)) throw new Error('Search provider returned an unexpected response');

  return Array.from(rss.matchAll(/<item>([\s\S]*?)<\/item>/g), ([, item]) => ({
    title: readRssField(item, 'title'),
    url: readRssField(item, 'link'),
    snippet: readRssField(item, 'description')
  }));
}

router.get('/', authMiddleware, async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query || query.length > 160) {
    return res.status(400).json({ error: 'Enter a study topic of up to 160 characters.' });
  }

  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])]
    .filter(term => !STOP_WORDS.has(term));
  const phrase = query.replace(/"/g, '').trim();
  const singularPhrase = phrase.replace(/\b([a-z]+[^siu])s$/i, '$1');
  const searches = await Promise.allSettled([
    searchArticles('site:geeksforgeeks.org ' + query),
    searchArticles('site:geeksforgeeks.org "' + singularPhrase + '"')
  ]);
  const isDsaOverview = /^(?:data structures? (?:and|&) algorithms?|dsa)$/i.test(phrase);
  const seen = new Set(isDsaOverview ? [DSA_GUIDE.url] : []);
  const results = [];

  for (const search of searches) {
    if (search.status !== 'fulfilled') continue;
    for (const item of search.value) {
      const url = readerUrl(item.url);
      if (!item.title || !url) continue;
      url.hash = '';

      const titleWords = new Set(item.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
      const words = new Set((item.title + ' ' + item.snippet + ' ' + decodeSearchPath(url.pathname))
        .toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
      const titleMatches = countMatches(terms, titleWords);
      const matches = countMatches(terms, words);
      if (!titleMatches || matches < Math.max(1, Math.ceil(terms.length / 2)) || seen.has(url.href)) continue;

      seen.add(url.href);
      results.push({ title: item.title, url: url.href, titleMatches, matches });
    }
  }

  const articles = results.sort((a, b) => b.titleMatches - a.titleMatches || b.matches - a.matches)
    .map(({ title, url }) => ({ title, url }));
  if (isDsaOverview) articles.unshift(DSA_GUIDE);

  return res.json({ results: articles.slice(0, 20), unavailable: !articles.length && searches.every(search => search.status === 'rejected') });
});

const ARTICLE_TAGS = new Set([
  'a', 'article', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 's', 'section', 'small', 'span', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul'
]);
const MEDIA_HOSTS = new Set([...READER_HOSTS, 'media.geeksforgeeks.org', 'images.geeksforgeeks.org',
  'write.geeksforgeeks.org', 'cdn.geeksforgeeks.org']);

function extractArticle(html, base) {
  const $ = load(html);
  const content = $('.article--viewer_content, .entry-content, .text.article--container').first();
  const title = $('h1').first().text().trim();
  if (!content.length || !content.text().trim()) return null;

  content.find('script, style, noscript, nav, aside, iframe, form, button, svg, .code-output-container, [hidden]').remove();
  const sections = [];
  const related = new Map();
  const currentUrl = new URL(base);
  currentUrl.hash = '';
  const headingIds = new Set();

  function getUrl(value) {
    try {
      return value ? new URL(value, base) : null;
    } catch {
      return null;
    }
  }

  function serialize(elements) {
    const nodes = [];
    for (const element of elements) {
      if (element.type === 'text') {
        nodes.push(element.data);
        continue;
      }
      if (element.type !== 'tag') continue;

      const tag = element.name;
      const attrs = element.attribs;
      const children = serialize(element.children || []);
      if (!ARTICLE_TAGS.has(tag)) {
        nodes.push(...children);
        continue;
      }

      const node = { tag, children };
      if (attrs.id) node.id = attrs.id;
      if (/^h[1-6]$/.test(tag)) {
        const label = $(element).text().trim();
        if (label) {
          let id = node.id || 'section-' + (sections.length + 1);
          while (headingIds.has(id)) id += '-section';
          node.id = id;
          headingIds.add(id);
          sections.push({ id, label, level: Number(tag[1]) });
        }
      }
      if (tag === 'a') {
        const target = getUrl(attrs.href);
        if (!target || !readerUrl(target.href)) {
          nodes.push(...children);
          continue;
        }
        node.url = target.href;
        const label = $(element).text().replace(/\s+/g, ' ').trim();
        if (label && target.pathname !== currentUrl.pathname && !related.has(node.url)) {
          related.set(node.url, { title: label, url: node.url });
        }
      }
      if (tag === 'img') {
        const image = getUrl(attrs['data-src'] || attrs.src);
        if (image?.protocol !== 'https:' || !MEDIA_HOSTS.has(image.hostname) ||
          image.port || image.username || image.password) continue;
        node.url = image.href;
        node.alt = attrs.alt || '';
      }
      if (tag === 'td' || tag === 'th') {
        node.colSpan = Number(attrs.colspan) || undefined;
        node.rowSpan = Number(attrs.rowspan) || undefined;
      }
      nodes.push(node);
    }
    return nodes;
  }

  const nodes = serialize(content.contents().toArray());
  return nodes.length ? { title, url: base.href, nodes, sections, related: [...related.values()] } : null;
}

router.get('/article', authMiddleware, async (req, res) => {
  let url = typeof req.query.url === 'string' && req.query.url.length <= 2048 ? readerUrl(req.query.url) : null;
  if (!url) return res.status(400).json({ error: 'Choose a GeeksforGeeks article.' });

  try {
    const signal = AbortSignal.timeout(7500);
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await fetch(url, { redirect: 'manual', signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        url = location && readerUrl(new URL(location, url).href);
        if (!url) break;
        continue;
      }

      if (!response.ok || !response.headers.get('content-type')?.includes('text/html') || !response.body) {
        await response.body?.cancel();
        break;
      }

      const decoder = new TextDecoder();
      let html = '';
      for await (const chunk of response.body) {
        html += decoder.decode(chunk, { stream: true });
        if (html.length > 2500000) break;
      }
      const article = extractArticle(html, url);
      if (article) return res.json(article);
      break;
    }
  } catch {
    // The publisher may time out or decline requests to the article.
  }
  return res.status(502).json({ error: 'This article could not be loaded. Try another result.' });
});

function countMatches(terms, words) {
  return terms.filter(term => words.has(term) || words.has(term + 's') ||
    (term.endsWith('s') && words.has(term.slice(0, -1)))).length;
}

function decodeSearchPath(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

module.exports = router;
