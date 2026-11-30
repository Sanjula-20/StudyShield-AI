import { createElement, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Globe, Search } from 'lucide-react';
import { api } from '../api';
import './StudyResources.css';

const ARTICLE_TAGS = new Set([
  'article', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'kbd', 'li', 'mark',
  'ol', 'p', 'pre', 's', 'section', 'small', 'span', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul'
]);

function renderArticle(nodes, onOpen) {
  return nodes.map((node, key) => {
    if (typeof node === 'string') return node;
    const { tag, id, url, alt, colSpan, rowSpan, children } = node;
    if (tag === 'img') {
      return <img key={key} id={id} src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" />;
    }
    const content = renderArticle(children, onOpen);
    if (tag === 'a') {
      return (
        <button key={key} id={id} className="study-reader-link" type="button"
          onClick={() => onOpen({ url })}>{content}</button>
      );
    }
    if (!ARTICLE_TAGS.has(tag)) return null;
    if (tag === 'br' || tag === 'hr') return createElement(tag, { key, id });
    return createElement(tag, { key, id, colSpan, rowSpan }, content);
  });
}

function jumpToSection(body, id) {
  const target = Array.from(body?.querySelectorAll('[id]') || []).find(element => element.id === id);
  target?.scrollIntoView({ block: 'start' });
}

export default function StudyResources({ session }) {
  const initialQuery = (session.subtopic?.trim() || session.topic?.trim() || '').slice(0, 160);
  const [input, setInput] = useState(initialQuery);
  const [search, setSearch] = useState({ query: initialQuery });
  const [response, setResponse] = useState(null);
  const [history, setHistory] = useState([]);
  const [article, setArticle] = useState(null);
  const [articleError, setArticleError] = useState('');
  const [subtopicFilter, setSubtopicFilter] = useState('');
  const reader = useRef(null);
  const articleBody = useRef(null);
  const { query } = search;
  const selected = history.at(-1);
  const filter = subtopicFilter.trim().toLowerCase();
  const linkedTopics = article?.related.filter(item => item.title.toLowerCase().includes(filter)) || [];

  useEffect(() => {
    if (!search.query) return;
    const controller = new AbortController();
    api.getStudyResources(search.query, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResponse(data); })
      .catch(() => {
        if (!controller.signal.aborted) setResponse({ results: [], unavailable: true });
      });
    return () => controller.abort();
  }, [search]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    api.getStudyArticle(selected.url, controller.signal)
      .then(data => { if (!controller.signal.aborted) setArticle(data); })
      .catch(error => {
        if (!controller.signal.aborted) setArticleError(error.message);
      });
    return () => controller.abort();
  }, [selected]);

  useEffect(() => {
    if (!article || !selected) return;
    const fragment = new URL(selected.url).hash.slice(1);
    if (fragment) {
      try {
        jumpToSection(articleBody.current, decodeURIComponent(fragment));
      } catch {
        jumpToSection(articleBody.current, fragment);
      }
    } else {
      reader.current?.scrollIntoView({ block: 'start' });
    }
  }, [article, selected]);

  function submit(event) {
    event.preventDefault();
    const value = input.trim();
    if (!value) return;
    setResponse(null);
    setSearch({ query: value });
  }

  function openArticle(next) {
    const url = new URL(next.url);
    if (article) {
      const current = new URL(article.url);
      if (url.origin === current.origin && url.pathname === current.pathname && url.search === current.search) {
        if (url.hash) {
          try {
            jumpToSection(articleBody.current, decodeURIComponent(url.hash.slice(1)));
          } catch {
            jumpToSection(articleBody.current, url.hash.slice(1));
          }
        } else {
          reader.current?.scrollIntoView({ block: 'start' });
        }
        return;
      }
    }
    setArticle(null);
    setArticleError('');
    setSubtopicFilter('');
    setHistory(previous => [...previous, next]);
  }

  function goBack() {
    setArticle(null);
    setArticleError('');
    setSubtopicFilter('');
    setHistory(previous => previous.slice(0, -1));
  }

  return (
    <section ref={reader} className="glass-panel study-resources" aria-labelledby="resources-heading">
      <h3 id="resources-heading"><Globe size={18} aria-hidden="true" /> Study Resources</h3>
      {selected ? (
        <>
          <button className="btn btn-secondary study-reader-back" type="button" onClick={goBack}>
            <ArrowLeft size={16} aria-hidden="true" /> {history.length > 1 ? 'Back to previous article' : 'Back to results'}
          </button>
          <article>
            <h4>{article?.title || selected.title || 'GeeksforGeeks article'}</h4>
            {!article && !articleError && <p role="status">Loading GeeksforGeeks article…</p>}
            {articleError && <p role="alert">{articleError}</p>}
            {article?.sections.length > 0 && (
              <details className="study-reader-index" open>
                <summary>On this page</summary>
                <ul>
                  {article.sections.map(section => (
                    <li key={section.id}>
                      <button className="study-reader-link" type="button" onClick={() => jumpToSection(articleBody.current, section.id)}>
                        {section.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {article?.related.length > 0 && (
              <details className="study-reader-index">
                <summary>Linked subtopics and articles ({article.related.length})</summary>
                {article.related.length > 12 && (
                  <input className="input-field study-reader-filter" aria-label="Filter linked subtopics"
                    placeholder="Filter linked subtopics" value={subtopicFilter}
                    onChange={event => setSubtopicFilter(event.target.value)} />
                )}
                {!linkedTopics.length && <p role="status">No linked subtopics match this filter.</p>}
                <ul>
                  {linkedTopics.map(item => (
                    <li key={item.url}>
                      <button className="study-reader-link" type="button" onClick={() => openArticle(item)}>{item.title}</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {article && <div className="study-reader-content" ref={articleBody}>{renderArticle(article.nodes, openArticle)}</div>}
          </article>
        </>
      ) : (
        <>
          <form onSubmit={submit}>
            <input className="input-field" aria-label="Study topic" value={input} onChange={event => setInput(event.target.value)}
              maxLength={160} placeholder="Search GeeksforGeeks tutorials" required />
            <button className="btn btn-primary" type="submit"><Search size={16} aria-hidden="true" /> Find tutorials</button>
          </form>
          {query && !response && <div role="status">Finding GeeksforGeeks tutorials for {query}…</div>}
          {response?.unavailable && <div role="status">GeeksforGeeks search is temporarily unavailable. Try again shortly.</div>}
          {response && !response.unavailable && response.results.length === 0 &&
            <div role="status">No GeeksforGeeks tutorials matched this search. Try a shorter topic.</div>}
          {response?.results.length > 0 && (
            <div className="study-resource-results">
              <h4>GeeksforGeeks tutorials</h4>
              {response.results.map(item => (
                <button key={item.url} type="button" className="btn btn-secondary" onClick={() => openArticle(item)}>
                  <span>{item.title}</span><ChevronRight size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
