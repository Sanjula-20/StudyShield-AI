import React, { useState, useEffect, useRef } from 'react';
import { Shield, Bot, Youtube, FileText, Play, Pause, Send, Plus, Trash2, X, AlertTriangle, Globe, Search } from 'lucide-react';
import { api } from '../api';
import StudyResources from '../components/StudyResources';

const ACTIVE_SESSION_STORAGE_KEY = 'studyshield_active_session';

function renderInlineTokens(text) {
  if (!text) return '';
  const tokens = text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`|\$[^$]+?\$)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i} style={{ color: 'var(--text-main)', fontWeight: '700' }}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2 && !tok.startsWith('**')) {
      return <em key={i} style={{ fontStyle: 'italic' }}>{tok.slice(1, -1)}</em>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return <code key={i} style={{ background: 'rgba(255, 255, 255, 0.12)', padding: '2px 6px', borderRadius: '4px', fontFamily: 'monospace', fontSize: '0.82rem', color: '#38bdf8' }}>{tok.slice(1, -1)}</code>;
    }
    if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
      return <span key={i} style={{ fontFamily: 'monospace', background: 'var(--primary-light)', color: 'var(--accent)', padding: '1px 6px', borderRadius: '4px', fontSize: '0.84rem' }}>{tok.slice(1, -1)}</span>;
    }
    return tok;
  });
}

function TutorMarkdownMessage({ content }) {
  if (!content) return null;

  const parts = content.split(/(```[\s\S]*?```)/g);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', color: 'var(--text-main)', fontSize: '0.88rem', lineHeight: '1.6' }}>
      {parts.map((part, pIdx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const firstLineEnd = part.indexOf('\n');
          const lang = firstLineEnd !== -1 ? part.slice(3, firstLineEnd).trim() : '';
          const codeText = firstLineEnd !== -1 ? part.slice(firstLineEnd + 1, -3) : part.slice(3, -3);

          return (
            <div key={pIdx} style={{ margin: '8px 0', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(255, 255, 255, 0.12)', background: '#0b0f19' }}>
              <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '5px 12px', fontSize: '0.7rem', fontWeight: '700', color: 'var(--accent)', textTransform: 'uppercase' }}>
                {lang || 'CODE'}
              </div>
              <pre style={{ margin: 0, padding: '12px 14px', overflowX: 'auto', fontSize: '0.82rem', fontFamily: 'monospace', color: '#e2e8f0', lineHeight: '1.5' }}>
                <code>{codeText.replace(/\r?\n$/, '')}</code>
              </pre>
            </div>
          );
        }

        const lines = part.split('\n');
        const renderedNodes = [];
        let tableBuffer = [];

        const flushTable = (key) => {
          if (tableBuffer.length === 0) return;
          const tableRows = tableBuffer.map(r => r.split('|').map(c => c.trim()).filter((cell, idx, arr) => Boolean(cell !== undefined) && idx > 0 && idx < arr.length - 1));
          const headerRow = tableRows[0] || [];
          const dataRows = tableRows.slice(2);

          renderedNodes.push(
            <div key={key} style={{ margin: '10px 0', overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.25)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ background: 'rgba(255,255,255,0.06)', borderBottom: '1px solid var(--glass-border)' }}>
                    {headerRow.map((h, hIdx) => (
                      <th key={hIdx} style={{ padding: '8px 12px', fontWeight: '700', color: 'var(--primary)' }}>
                        {renderInlineTokens(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dataRows.map((row, rIdx) => (
                    <tr key={rIdx} style={{ borderBottom: rIdx < dataRows.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none', background: rIdx % 2 === 1 ? 'rgba(255,255,255,0.02)' : 'transparent' }}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} style={{ padding: '8px 12px', color: 'var(--text-main)' }}>
                          {renderInlineTokens(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          tableBuffer = [];
        };

        lines.forEach((line, lIdx) => {
          const trimmed = line.trim();

          if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
            tableBuffer.push(trimmed);
            return;
          } else if (tableBuffer.length > 0) {
            flushTable(`tbl_${pIdx}_${lIdx}`);
          }

          if (!trimmed) {
            renderedNodes.push(<div key={`sp_${lIdx}`} style={{ height: '6px' }} />);
            return;
          }

          if (/^(\-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
            renderedNodes.push(<hr key={`hr_${lIdx}`} style={{ border: 'none', borderTop: '1px solid var(--glass-border)', margin: '10px 0' }} />);
            return;
          }

          if (trimmed.startsWith('>')) {
            renderedNodes.push(
              <blockquote key={`bq_${lIdx}`} style={{ margin: '6px 0', padding: '6px 14px', borderLeft: '3px solid var(--primary)', background: 'var(--primary-light)', borderRadius: '0 8px 8px 0', fontStyle: 'italic' }}>
                {renderInlineTokens(trimmed.replace(/^>\s*/, ''))}
              </blockquote>
            );
            return;
          }

          if (trimmed.startsWith('#')) {
            const hMatch = trimmed.match(/^#+/);
            const level = hMatch ? hMatch[0].length : 1;
            const headerText = trimmed.replace(/^#+\s*/, '');
            const fontSize = level === 1 ? '1.15rem' : level === 2 ? '1.02rem' : '0.94rem';
            renderedNodes.push(
              <div key={`h_${lIdx}`} style={{ fontWeight: '800', fontSize, color: 'var(--primary)', marginTop: '8px', marginBottom: '2px', letterSpacing: '-0.01em' }}>
                {renderInlineTokens(headerText)}
              </div>
            );
            return;
          }

          const listMatch = trimmed.match(/^([-*+]|\d+\.)\s+(.*)$/);
          if (listMatch) {
            const marker = listMatch[1];
            const text = listMatch[2];
            renderedNodes.push(
              <div key={`li_${lIdx}`} style={{ display: 'flex', gap: '8px', marginLeft: '6px', alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--primary)', fontWeight: '700', fontSize: '0.85rem', minWidth: '14px' }}>
                  {marker.endsWith('.') ? marker : '•'}
                </span>
                <div style={{ flex: 1 }}>{renderInlineTokens(text)}</div>
              </div>
            );
            return;
          }

          renderedNodes.push(
            <div key={`p_${lIdx}`}>
              {renderInlineTokens(trimmed)}
            </div>
          );
        });

        if (tableBuffer.length > 0) {
          flushTable(`tbl_end_${pIdx}`);
        }

        return <React.Fragment key={pIdx}>{renderedNodes}</React.Fragment>;
      })}
    </div>
  );
}

const INTERRUPTION_MS = 60_000;

export default function FocusModeView({ session, onSessionCompleted, onCancelSession, onFocusEnded }) {
  const sessId = session._id || session.id;

  const [sessionStatus, setSessionStatus] = useState('ACTIVE');
  const sessionStatusRef = useRef('ACTIVE');

  useEffect(() => {
    sessionStatusRef.current = sessionStatus;
  }, [sessionStatus]);

  // Timestamps for real timer persistence
  const [startTimeMs, setStartTimeMs] = useState(Date.now());
  const [accumulatedPauseMs, setAccumulatedPauseMs] = useState(0);
  const [pausedAtMs, setPausedAtMs] = useState(null);

  // Focus Violations: { count: number, events: [] }
  const [focusViolations, setFocusViolations] = useState({ count: 0, events: [] });
  const focusViolationsRef = useRef(focusViolations);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [outcomeSaveStatus, setOutcomeSaveStatus] = useState('saving');
  const [outcomeSaveError, setOutcomeSaveError] = useState('');
  const [endError, setEndError] = useState('');
  const isInvalid = sessionStatus === 'INVALID';
  const isInterrupted = sessionStatus === 'INTERRUPTED';
  const focusEnded = isInvalid || isInterrupted;
  const awaySinceRef = useRef(null);

  // Time & Timer state
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Tab & In-App UI state
  const [activeTab, setActiveTab] = useState('tutor'); // 'tutor' | 'youtube' | 'notes' | 'resources'

  const messagesEndRef = useRef(null);

  // AI Tutor State
  const [tutorKnowledgeLevel, setTutorKnowledgeLevel] = useState(session.knowledgeLevel || 'Beginner');
  const [tutorMessages, setTutorMessages] = useState([
    {
      role: 'assistant',
      content: `What would you like to learn about **${session.subtopic?.trim() || session.topic}**?\n\nAsk a question, work through an example, or try a practice problem.`
    }
  ]);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);

  useEffect(() => {
    if (activeTab === 'tutor') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [tutorMessages, tutorLoading, activeTab]);

  // YouTube State
  const [ytQuery, setYtQuery] = useState(session.topic);
  const [ytVideos, setYtVideos] = useState([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState(null);
  const [ytMetadata, setYtMetadata] = useState(null);
  const [activeVideo, setActiveVideo] = useState(null);
  const [quickVideoNote, setQuickVideoNote] = useState('');
  const [savingVideoNote, setSavingVideoNote] = useState(false);

  // Notes State
  const [notes, setNotes] = useState([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  // 1. INITIAL SESSION MOUNT & REFRESH RESTORATION
  useEffect(() => {
    const stored = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    let start = Date.now();
    let accPause = 0;
    let pauseAt = null;
    let status = 'ACTIVE';
    let awaySince = null;
    let violations = { count: 0, events: [] };

    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && (parsed.sessionId === sessId || parsed._id === sessId || parsed.id === sessId)) {
          start = parsed.startTimeMs || start;
          accPause = parsed.accumulatedPauseMs || 0;
          pauseAt = parsed.pausedAtMs || null;
          status = parsed.status || 'ACTIVE';
          awaySince = parsed.awaySince || null;
          violations = parsed.focusViolations || { count: 0, events: [] };
        }
      } catch (e) {
        console.error('Failed to parse localStorage active session', e);
      }
    }

    setStartTimeMs(start);
    setAccumulatedPauseMs(accPause);
    setPausedAtMs(pauseAt);
    setSessionStatus(status);
    focusViolationsRef.current = violations;
    setFocusViolations(violations);

    const expiredAway = status === 'ACTIVE' && awaySince && Date.now() - awaySince >= INTERRUPTION_MS;
    if (violations.count >= 3 || status === 'INTERRUPTED' || expiredAway) {
      const outcome = violations.count >= 3 ? 'INVALID' : 'INTERRUPTED';
      const endedAt = pauseAt || awaySince || Date.now();
      sessionStatusRef.current = outcome;
      setSessionStatus(outcome);
      setPausedAtMs(endedAt);
      setShowWarningModal(true);
      saveSessionToStorage({ startTimeMs: start, accumulatedPauseMs: accPause, status: outcome, pausedAtMs: endedAt });
      saveFocusOutcome(outcome, start, accPause, endedAt);
      return;
    }
    awaySinceRef.current = document.hidden ? awaySince : null;

    attemptFullscreen();

    loadNotes();
    loadVideos(session.topic);
  }, [sessId]);

  const attemptFullscreen = () => {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.warn('Fullscreen permission denied or unsupported:', err.message);
      });
    }
  };

  // Helper to persist active session snapshot to localStorage
  const saveSessionToStorage = (updatedFields = {}) => {
    const snapshot = {
      sessionId: sessId,
      _id: sessId,
      topic: session.topic,
      subtopic: session.subtopic,
      learningGoal: session.learningGoal,
      knowledgeLevel: session.knowledgeLevel,
      plannedDuration: session.plannedDuration,
      startTimeMs,
      accumulatedPauseMs,
      pausedAtMs,
      status: sessionStatus,
      focusViolations: focusViolationsRef.current,
      awaySince: awaySinceRef.current,
      ...updatedFields
    };
    localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
  };

  // 2. REAL TIMESTAMP TIMER ENGINE
  useEffect(() => {
    let interval = null;

    const calcElapsed = () => {
      let effectiveMs = 0;
      if (sessionStatus === 'ACTIVE') {
        effectiveMs = Date.now() - startTimeMs - accumulatedPauseMs;
      } else {
        effectiveMs = (pausedAtMs || Date.now()) - startTimeMs - accumulatedPauseMs;
      }
      const secs = Math.max(0, Math.floor(effectiveMs / 1000));
      setElapsedSeconds(secs);
    };

    calcElapsed();

    if (sessionStatus === 'ACTIVE') {
      interval = setInterval(() => {
        calcElapsed();
        if (sessionStatusRef.current === 'ACTIVE') saveSessionToStorage();
      }, 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [sessionStatus, startTimeMs, accumulatedPauseMs, pausedAtMs]);

  useEffect(() => {
    let wasHidden = document.hidden;
    let awayTimer;

    function interruptIfOverdue() {
      const awaySince = awaySinceRef.current;
      if (!awaySince || sessionStatusRef.current !== 'ACTIVE' || Date.now() - awaySince < INTERRUPTION_MS) return;
      finishFocusOutcome('INTERRUPTED', awaySince);
    }

    function finishFocusOutcome(status, endedAt) {
      awaySinceRef.current = null;
      sessionStatusRef.current = status;
      setSessionStatus(status);
      setPausedAtMs(endedAt);
      setShowWarningModal(true);
      saveSessionToStorage({ status, pausedAtMs: endedAt });
      saveFocusOutcome(status, startTimeMs, accumulatedPauseMs, endedAt);
    }

    function scheduleInterrupt() {
      clearTimeout(awayTimer);
      if (awaySinceRef.current) {
        const remaining = Math.max(0, INTERRUPTION_MS - (Date.now() - awaySinceRef.current));
        awayTimer = setTimeout(interruptIfOverdue, remaining);
      }
    }

    function handleVisibilityChange() {
      const hidden = document.hidden;
      if (hidden === wasHidden) return;
      wasHidden = hidden;
      if (!hidden) {
        clearTimeout(awayTimer);
        interruptIfOverdue();
        if (awaySinceRef.current) {
          awaySinceRef.current = null;
          if (sessionStatusRef.current === 'ACTIVE') saveSessionToStorage();
        }
        return;
      }
      if (sessionStatusRef.current !== 'ACTIVE') return;

      const now = Date.now();
      const previous = focusViolationsRef.current;
      const next = {
        count: previous.count + 1,
        events: [...previous.events, { type: 'TAB_SWITCH_LEAVE', timestamp: new Date(now).toISOString() }]
      };
      focusViolationsRef.current = next;
      setFocusViolations(next);
      setShowWarningModal(true);

      if (next.count >= 3) {
        finishFocusOutcome('INVALID', now);
      } else {
        awaySinceRef.current = now;
        saveSessionToStorage();
        scheduleInterrupt();
      }
    }

    if (wasHidden) scheduleInterrupt();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearTimeout(awayTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [sessId, sessionStatus, startTimeMs, accumulatedPauseMs, pausedAtMs]);

  async function saveFocusOutcome(status, startedAt, pausedMs, endedAt) {
    setOutcomeSaveStatus('saving');
    setOutcomeSaveError('');
    const actualMinutes = Math.max(0, Math.round((endedAt - startedAt - pausedMs) / 600) / 100);
    try {
      const save = status === 'INVALID' ? api.invalidateSession : api.interruptSession;
      await save(sessId, actualMinutes, focusViolationsRef.current.count);
      setOutcomeSaveStatus('saved');
    } catch (error) {
      setOutcomeSaveError(error.message);
      setOutcomeSaveStatus('failed');
    }
  }

  function handleWarningAction() {
    if (!focusEnded) {
      setShowWarningModal(false);
      attemptFullscreen();
      return;
    }

    if (outcomeSaveStatus === 'failed') {
      saveFocusOutcome(sessionStatus, startTimeMs, accumulatedPauseMs, pausedAtMs);
      return;
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    onFocusEnded();
  }

  // 5. RESUME FOCUS HANDLER
  const handleResumeFocus = async () => {
    const now = Date.now();
    let additionalPause = 0;
    if (pausedAtMs) {
      additionalPause = now - pausedAtMs;
    }
    const nextAccPause = accumulatedPauseMs + additionalPause;

    setAccumulatedPauseMs(nextAccPause);
    setPausedAtMs(null);
    setSessionStatus('ACTIVE');
    setShowWarningModal(false);

    attemptFullscreen();

    const actualMins = Math.max(1, Math.round(elapsedSeconds / 60));
    try {
      await api.updateSessionStatus(sessId, 'ACTIVE', actualMins);
    } catch (e) {
      console.error('Failed to sync active status with backend', e);
    }

    saveSessionToStorage({
      status: 'ACTIVE',
      pausedAtMs: null,
      accumulatedPauseMs: nextAccPause
    });
  };

  // 6. TOGGLE MANUAL PAUSE/RESUME
  const handleToggleManualPause = async () => {
    if (focusEnded) return;
    if (sessionStatus === 'ACTIVE') {
      const now = Date.now();
      sessionStatusRef.current = 'PAUSED';
      setSessionStatus('PAUSED');
      setPausedAtMs(now);
      const actualMins = Math.max(1, Math.round(elapsedSeconds / 60));
      try {
        await api.updateSessionStatus(sessId, 'PAUSED', actualMins);
      } catch (e) { }
      saveSessionToStorage({ status: 'PAUSED', pausedAtMs: now });
    } else {
      handleResumeFocus();
    }
  };

  // 7. END SESSION HANDLER
  const handleEndSession = async (isCompleted = true) => {
    if (!['ACTIVE', 'PAUSED'].includes(sessionStatusRef.current)) return;
    sessionStatusRef.current = isCompleted ? 'COMPLETING' : 'CANCELLED';
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => { });
    }

    const plannedSecs = (session.plannedDuration || 45) * 60;
    const actualMins = Math.round(elapsedSeconds * 100 / 60) / 100;
    const isEarly = elapsedSeconds < plannedSecs;
    setEndError('');

    try {
      if (isCompleted) {
        const result = await api.completeSession(sessId, actualMins, isEarly);
        localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        onSessionCompleted(result.session);
      } else {
        await onCancelSession(sessId, actualMins);
      }
    } catch (error) {
      sessionStatusRef.current = sessionStatus;
      setEndError(error.message || 'Could not end the session. Please try again.');
    }
  };

  // Calculate Timer Displays
  const plannedSeconds = (session.plannedDuration || 45) * 60;
  const remainingSeconds = Math.max(0, plannedSeconds - elapsedSeconds);
  const formatTime = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Data Handlers
  const loadNotes = async () => {
    try {
      const data = await api.getNotes(sessId, session.topic);
      setNotes(data.notes || []);
    } catch (err) {
      console.error('Failed to load notes', err);
    }
  };

  const loadVideos = async (q) => {
    setYtLoading(true);
    setYtError(null);
    try {
      const data = await api.searchYouTube(q, session.topic, session.subtopic);
      setYtVideos(data.items || []);
      setYtMetadata({
        isFallback: data.isFallback,
        isQuotaExceeded: data.isQuotaExceeded,
        isBlocked: data.isBlocked,
        message: data.message,
        count: data.count
      });
    } catch (err) {
      console.error('Failed to load videos', err);
      setYtError(err.message || 'Unable to load educational videos. Please try again.');
      setYtVideos([]);
    } finally {
      setYtLoading(false);
    }
  };

  const handleSaveVideoNote = async (video) => {
    if (!quickVideoNote.trim() || savingVideoNote) return;
    setSavingVideoNote(true);
    try {
      await api.createNote({
        sessionId: sessId,
        topic: session.topic,
        title: `Video Note: ${video.title.substring(0, 30)}...`,
        content: `${quickVideoNote.trim()}\n\n[Reference Video: ${video.title} (${video.channelTitle})]`
      });
      setQuickVideoNote('');
      await loadNotes();
    } catch (err) {
      console.error('Failed to save video note', err);
    } finally {
      setSavingVideoNote(false);
    }
  };

  const handleSendTutorMessage = async (e, customText) => {
    if (e) e.preventDefault();
    const textToSend = customText !== undefined ? customText : tutorInput;
    if (!textToSend || !textToSend.trim() || tutorLoading) return;

    const userText = textToSend.trim();
    setTutorInput('');
    setTutorMessages(prev => [...prev, { role: 'user', content: userText }]);
    setTutorLoading(true);

    const abortController = new AbortController();
    const clientTimeout = setTimeout(() => abortController.abort(), 30000);

    try {
      const response = await api.sendTutorMessage({
        topic: session.topic,
        subtopic: session.subtopic,
        learningGoal: session.learningGoal,
        knowledgeLevel: tutorKnowledgeLevel || session.knowledgeLevel || 'Beginner',
        message: userText,
        sessionId: sessId
      }, { signal: abortController.signal });

      setTutorMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: response.reply
        }
      ]);
    } catch (err) {
      if (!customText) setTutorInput(current => current || userText);
      let errorMsg = err.message || 'Sorry, I encountered an issue connecting to the AI Tutor. Please try again.';
      if (err.name === 'AbortError' || err.message?.includes('aborted') || err.message?.includes('timed out')) {
        errorMsg = 'Request timed out after 30 seconds. Please check your network and try asking again.';
      }
      setTutorMessages(prev => [...prev, { role: 'assistant', content: `⚠️ **AI Tutor Notice:** ${errorMsg}`, isError: true }]);
    } finally {
      clearTimeout(clientTimeout);
      setTutorLoading(false);
    }
  };

  const handleSaveNote = async (e) => {
    e.preventDefault();
    if (!noteContent.trim() || noteSaving) return;

    setNoteSaving(true);
    try {
      const data = await api.createNote({
        topic: session.topic,
        title: noteTitle || `${session.topic} Key Takeaway`,
        content: noteContent,
        sessionId: sessId
      });
      setNoteTitle('');
      setNoteContent('');
      setNotes(prev => [data.note, ...prev]);
    } catch (err) {
      console.error('Failed to save note', err);
    } finally {
      setNoteSaving(false);
    }
  };

  const handleDeleteNote = async (id) => {
    try {
      await api.deleteNote(id);
      setNotes(prev => prev.filter(n => n._id !== id && n.id !== id));
    } catch (err) {
      console.error('Failed to delete note', err);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', maxWidth: '1100px', margin: '0 auto' }}>

      {/* Focus violation warning and final outcome */}
      {showWarningModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.85)',
          backdropFilter: 'blur(8px)',
          zIndex: 9998,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          textAlign: 'center'
        }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="violation-title" className="glass-panel glass-glow" style={{ maxWidth: '440px', width: '100%', padding: '28px' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'rgba(245, 158, 11, 0.2)', border: '2px solid #f59e0b',
              margin: '0 auto 16px auto', display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <AlertTriangle size={32} color="#fbbf24" />
            </div>

            <span className="badge badge-amber" style={{ marginBottom: '10px' }}>
              {isInvalid ? 'Focus violation limit reached' : 'Focus mode warning'}
            </span>

            <h3 id="violation-title" style={{ fontSize: '1.4rem', fontWeight: '800', margin: '8px 0', color: '#fff' }}>
              {isInvalid ? 'Invalid session' : isInterrupted ? 'Interrupted session' : 'You left the StudyShield tab'}
            </h3>

            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: '1.5', marginBottom: '20px' }}>
              {isInvalid
                ? 'Three focus violations ended this session. It will appear in Progress & Mastery.'
                : isInterrupted
                  ? 'You were away from the StudyShield tab for at least 60 seconds.'
                  : <>You switched away while studying <strong>{session.topic}</strong>. Return within 60 seconds to keep the session active.</>}
            </p>

            <div style={{
              background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.3)',
              padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem', color: '#fbbf24',
              marginBottom: '24px', fontWeight: '700'
            }}>
              Focus Violations: {focusViolations.count} / 3
            </div>

            {focusEnded && outcomeSaveError && <p role="alert">{outcomeSaveError}</p>}
            <button
              onClick={handleWarningAction}
              disabled={focusEnded && outcomeSaveStatus === 'saving'}
              className="btn btn-primary"
              style={{ width: '100%', padding: '12px', fontSize: '0.95rem' }}
            >
              {!focusEnded ? 'Return to Study' : {
                saving: 'Saving session outcome…',
                failed: 'Retry saving session',
                saved: 'View Progress & Mastery'
              }[outcomeSaveStatus]}
            </button>
          </div>
        </div>
      )}



      {/* Top Header Bar with Live Timer & Controls */}
      <div className="glass-panel" style={{ padding: '20px 24px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className={`badge ${sessionStatus === 'ACTIVE' ? 'badge-cyan' : 'badge-amber'}`}>
                {isInvalid ? 'Invalid session' : isInterrupted ? 'Interrupted session' : sessionStatus === 'ACTIVE' ? 'Focus Active' : 'Focus Paused'}
              </span>
              <span className="badge badge-purple">{session.topic}</span>
              <span className={`badge ${focusViolations.count > 0 ? 'badge-rose' : 'badge-emerald'}`}>
                Focus Violations: {Math.min(3, focusViolations.count)} / 3
              </span>
            </div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: '800', margin: 0 }}>
              {session.topic} {session.subtopic ? `• ${session.subtopic}` : ''}
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>
              Goal: {session.learningGoal || 'Master core principles'}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Remaining Time</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.8rem', fontWeight: '800', color: sessionStatus === 'ACTIVE' ? 'var(--primary)' : '#fbbf24' }}>
                {formatTime(remainingSeconds)}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handleToggleManualPause}
                disabled={focusEnded}
                className="btn btn-secondary"
                style={{ padding: '10px 14px' }}
                title={sessionStatus === 'ACTIVE' ? 'Pause Session' : 'Resume Session'}
              >
                {sessionStatus === 'ACTIVE' ? <Pause size={18} /> : <Play size={18} color="var(--emerald)" />}
              </button>
              <button
                onClick={() => handleEndSession(true)}
                disabled={focusEnded}
                className="btn btn-accent"
                style={{ padding: '10px 16px', fontSize: '0.85rem' }}
              >
                Finish & Take Assessment
              </button>
            </div>
          </div>
        </div>
      </div>

      {endError && <p role="alert" style={{ color: 'var(--rose)' }}>{endError}</p>}

      {/* Main Workspace Layout */}
      <div className="desktop-grid-workspace">
        {/* Sidebar Nav */}
        <div className="glass-panel" style={{ padding: '16px', height: 'fit-content', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '4px' }}>
            Learning Tools
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <button
              onClick={() => setActiveTab('tutor')}
              className={`btn ${activeTab === 'tutor' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            >
              <Bot size={18} />
              <span>AI Tutor Chat</span>
            </button>

            <button
              onClick={() => setActiveTab('youtube')}
              className={`btn ${activeTab === 'youtube' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            >
              <Youtube size={18} />
              <span>Educational Videos</span>
            </button>

            <button
              onClick={() => setActiveTab('notes')}
              className={`btn ${activeTab === 'notes' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            >
              <FileText size={18} />
              <span>Study Notes</span>
            </button>

            <button
              onClick={() => setActiveTab('resources')}
              className={`btn ${activeTab === 'resources' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
            >
              <Globe size={18} />
              <span>Study Resources</span>
            </button>
          </div>

          <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--glass-border)' }}>
            <button
              onClick={() => handleEndSession(false)}
              disabled={focusEnded}
              className="btn btn-danger"
              style={{ width: '100%', padding: '10px', fontSize: '0.82rem' }}
            >
              Cancel Session
            </button>
          </div>
        </div>

        {/* Tool View Display */}
        <div className="glass-panel" style={{ padding: '20px', minHeight: '480px', display: 'flex', flexDirection: 'column' }}>
          {/* TAB 1: AI TUTOR */}
          {activeTab === 'tutor' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--glass-border)', paddingBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bot size={20} color="var(--primary)" />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: '700', margin: 0 }}>AI Tutor Chat</h3>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <select
                    value={tutorKnowledgeLevel}
                    onChange={(e) => setTutorKnowledgeLevel(e.target.value)}
                    style={{
                      background: 'var(--bg-surface)',
                      color: 'var(--text-main)',
                      border: '1px solid var(--glass-border)',
                      borderRadius: '8px',
                      padding: '3px 8px',
                      fontSize: '0.78rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                    title="Student Knowledge Level"
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                  </select>
                </div>
              </div>

              {/* Chat Messages */}
              <div style={{
                flex: 1,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                minHeight: '340px',
                maxHeight: '480px',
                paddingRight: '6px',
                scrollBehavior: 'smooth'
              }}>
                {tutorMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    style={{
                      alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: msg.role === 'user' ? '80%' : '94%',
                      padding: '14px 18px',
                      borderRadius: '16px',
                      background: msg.role === 'user'
                        ? 'var(--primary-light)'
                        : msg.isError
                          ? 'rgba(239, 68, 68, 0.12)'
                          : 'var(--bg-surface)',
                      border: `1px solid ${msg.role === 'user' ? 'var(--glass-border-hover)' : msg.isError ? 'rgba(239, 68, 68, 0.35)' : 'var(--glass-border)'}`,
                      boxShadow: msg.role === 'user' ? '0 2px 8px var(--primary-glow)' : '0 2px 8px rgba(0,0,0,0.2)'
                    }}
                  >
                    <div style={{
                      fontSize: '0.72rem',
                      fontWeight: '800',
                      color: msg.role === 'user' ? 'var(--primary)' : msg.isError ? '#ef4444' : 'var(--accent)',
                      marginBottom: '6px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em'
                    }}>
                      {msg.role === 'user' ? 'You' : 'StudyShield AI Tutor'}
                    </div>
                    <TutorMarkdownMessage content={msg.content} />
                  </div>
                ))}

                {tutorLoading && (
                  <div style={{
                    alignSelf: 'flex-start',
                    padding: '12px 18px',
                    borderRadius: '16px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--glass-border)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    fontSize: '0.85rem',
                    color: 'var(--text-muted)'
                  }}>
                    <div style={{ width: '14px', height: '14px', border: '2px solid var(--primary)', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                    <span>StudyShield AI is thinking...</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Chat Input & Quick Action Chips */}
              <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
                  <button
                    type="button"
                    onClick={(e) => handleSendTutorMessage(e, 'Give me a progressive hint to help me think through this concept')}
                    style={{ fontSize: '0.72rem', padding: '5px 12px', borderRadius: '12px', background: 'var(--primary-light)', border: '1px solid var(--glass-border)', color: 'var(--primary)', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                  >
                    💡 Hint
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleSendTutorMessage(e, 'Can you share a practical, real-world example of how this is applied?')}
                    style={{ fontSize: '0.72rem', padding: '5px 12px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.3)', color: '#34d399', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                  >
                    🧩 Real-World Example
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleSendTutorMessage(e, 'Could you simplify this concept into simpler terms with an everyday analogy?')}
                    style={{ fontSize: '0.72rem', padding: '5px 12px', borderRadius: '12px', background: 'var(--accent-light)', border: '1px solid var(--glass-border)', color: 'var(--accent)', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                  >
                    🔍 Simplify
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleSendTutorMessage(e, `Show a clean, well-commented code implementation for this concept.`)}
                    style={{ fontSize: '0.72rem', padding: '5px 12px', borderRadius: '12px', background: 'rgba(236, 72, 153, 0.15)', border: '1px solid rgba(236, 72, 153, 0.3)', color: '#f472b6', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                  >
                    💻 Code Snippet
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleSendTutorMessage(e, `Ask me a quick practice check question to test my understanding.`)}
                    style={{ fontSize: '0.72rem', padding: '5px 12px', borderRadius: '12px', background: 'rgba(245, 158, 11, 0.15)', border: '1px solid rgba(245, 158, 11, 0.3)', color: '#fbbf24', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                  >
                    🧠 Test My Understanding
                  </button>
                </div>

                <form onSubmit={handleSendTutorMessage} style={{ display: 'flex', gap: '10px' }}>
                  <input
                    type="text"
                    placeholder={`Ask a question about ${session.topic}...`}
                    value={tutorInput}
                    onChange={(e) => setTutorInput(e.target.value)}
                    className="input-field"
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="btn btn-primary" style={{ padding: '0 18px' }} disabled={tutorLoading}>
                    <Send size={18} />
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 2: EDUCATIONAL YOUTUBE */}
          {activeTab === 'youtube' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--glass-border)', paddingBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Youtube size={20} color="var(--rose)" />
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: '700', margin: 0 }}>Educational YouTube Video Search</h3>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                      Topic Filter: <span style={{ color: 'var(--primary)', fontWeight: '700' }}>{session.topic}</span>
                    </div>
                  </div>
                </div>
                <span className="badge badge-cyan">Controlled API</span>
              </div>

              {/* YouTube Search Form */}
              <form onSubmit={(e) => { e.preventDefault(); if (ytQuery.trim()) loadVideos(ytQuery); }} style={{ display: 'flex', gap: '8px' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    type="text"
                    placeholder={`Search YouTube for educational videos on ${session.topic}...`}
                    value={ytQuery}
                    onChange={(e) => setYtQuery(e.target.value)}
                    className="input-field"
                    style={{ paddingLeft: '38px', fontSize: '0.88rem' }}
                  />
                  <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                </div>
                <button type="submit" className="btn btn-primary" style={{ padding: '0 18px', fontSize: '0.85rem' }} disabled={ytLoading}>
                  <Search size={16} /> Search
                </button>
              </form>

              {/* Quick Topic Search Chips */}
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
                <button
                  type="button"
                  onClick={() => { const q = `${session.topic} Full Course`; setYtQuery(q); loadVideos(q); }}
                  style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--primary-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--primary)', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                >
                  🎓 {session.topic} Course
                </button>
                <button
                  type="button"
                  onClick={() => { const q = `${session.topic} visual animation explanation`; setYtQuery(q); loadVideos(q); }}
                  style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--accent-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--accent)', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                >
                  🧩 Visualizer
                </button>
                <button
                  type="button"
                  onClick={() => { const q = `${session.topic} code implementation tutorial`; setYtQuery(q); loadVideos(q); }}
                  style={{ fontSize: '0.75rem', padding: '4px 10px', borderRadius: '12px', background: 'var(--emerald-light)', border: '1px solid var(--glass-border-hover)', color: 'var(--emerald)', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: '600' }}
                >
                  💻 Code Walkthrough
                </button>
              </div>

              {/* Disclaimer */}
              <div style={{
                fontSize: '0.78rem', padding: '8px 12px', borderRadius: '8px',
                background: 'var(--primary-light)', border: '1px solid var(--glass-border)',
                color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '8px'
              }}>
                <Shield size={16} color="var(--primary)" />
                <span>StudyShield isolates educational video search. Searches automatically append study context so non-academic distraction is filtered out.</span>
              </div>

              {ytLoading && (
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Fetching strictly educational YouTube videos...
                </div>
              )}

              {ytError && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid var(--rose)', color: 'var(--rose)', fontSize: '0.85rem' }}>
                  {ytError}
                </div>
              )}

              {/* Video List */}
              {!ytLoading && (ytMetadata?.isBlocked || ytVideos.length === 0) && (
                <div style={{
                  textAlign: 'center',
                  padding: '24px 18px',
                  background: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.25)',
                  borderRadius: 'var(--radius-md)',
                  color: '#f87171'
                }}>
                  <div style={{ fontSize: '1.8rem', marginBottom: '8px' }}>🚫</div>
                  <div style={{ fontWeight: '800', fontSize: '0.95rem', marginBottom: '6px' }}>
                    {ytMetadata?.isBlocked ? 'Non-Academic Search Intercepted' : 'No Educational Videos Found'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#fca5a5', lineHeight: '1.5', maxWidth: '420px', margin: '0 auto' }}>
                    {ytMetadata?.message || `Entertainment queries (TV serials, promos, movies, gaming) are blocked during focus mode. Search for academic topics like "${session.topic} tutorial" or "coding principles".`}
                  </div>
                </div>
              )}

              {!ytLoading && ytVideos.length > 0 && (
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '340px' }}>
                  {ytVideos.map(video => (
                    <div
                      key={video.id || video.videoId}
                      style={{
                        display: 'flex', gap: '12px', padding: '12px', borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)', border: '1px solid var(--glass-border)', alignItems: 'center'
                      }}
                    >
                      <div style={{ position: 'relative', minWidth: '110px', width: '110px', height: '68px', borderRadius: '6px', overflow: 'hidden' }}>
                        <img src={video.thumbnail} alt={video.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <span style={{ position: 'absolute', bottom: '4px', right: '4px', background: 'rgba(0,0,0,0.85)', color: '#fff', fontSize: '0.65rem', fontWeight: '700', padding: '2px 5px', borderRadius: '4px' }}>
                          {video.duration || '15 mins'}
                        </span>
                      </div>
                      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <h4 style={{ fontSize: '0.88rem', fontWeight: '700', margin: 0, color: 'var(--text-main)', lineHeight: '1.3' }}>
                          {video.title}
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: '500' }}>
                          {video.channelTitle}
                        </div>
                        <div style={{ marginTop: 'auto', display: 'flex', gap: '8px' }}>
                          <button
                            onClick={() => setActiveVideo(video)}
                            className="btn btn-primary"
                            style={{ padding: '4px 10px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px', minHeight: '30px' }}
                          >
                            <Play size={12} /> Watch Video
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Active Video Player Modal */}
              {activeVideo && (
                <div style={{
                  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                  background: 'rgba(15, 23, 42, 0.9)', backdropFilter: 'blur(10px)',
                  zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
                }}>
                  <div className="glass-panel glass-glow" style={{ maxWidth: '780px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '24px', position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                      <h3 style={{ fontSize: '1.1rem', fontWeight: '800', color: '#fff', margin: 0, flex: 1, paddingRight: '12px' }}>
                        {activeVideo.title}
                      </h3>
                      <button onClick={() => setActiveVideo(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                        <X size={24} />
                      </button>
                    </div>

                    <div style={{ width: '100%', height: '380px', borderRadius: '12px', overflow: 'hidden', background: '#000', marginBottom: '16px' }}>
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${activeVideo.videoId || activeVideo.id}?autoplay=1&rel=0`}
                        title={activeVideo.title}
                        style={{ width: '100%', height: '100%', border: 0 }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>

                    <div style={{ background: 'var(--bg-surface)', padding: '14px', borderRadius: '10px', border: '1px solid var(--glass-border)' }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: '700', color: 'var(--primary)', marginBottom: '6px' }}>
                        Take Note for this Video:
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="text"
                          placeholder="Write key takeaways from this educational video..."
                          value={quickVideoNote}
                          onChange={(e) => setQuickVideoNote(e.target.value)}
                          className="input-field"
                          style={{ flex: 1, fontSize: '0.85rem' }}
                        />
                        <button
                          onClick={() => handleSaveVideoNote(activeVideo)}
                          className="btn btn-primary"
                          style={{ padding: '0 16px', fontSize: '0.82rem' }}
                          disabled={savingVideoNote}
                        >
                          Save Note
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: NOTES */}
          {activeTab === 'notes' && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--glass-border)', paddingBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={20} color="var(--primary)" />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: '700', margin: 0 }}>Topic Study Notes</h3>
                </div>
                <span className="badge badge-purple">{notes.length} Notes</span>
              </div>

              <form onSubmit={handleSaveNote} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <input
                  type="text"
                  placeholder="Note Title..."
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  className="input-field"
                />
                <textarea
                  placeholder="Write your study notes here..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="input-field"
                  rows={3}
                  style={{ resize: 'vertical' }}
                />
                <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-end', padding: '8px 16px', fontSize: '0.82rem' }} disabled={noteSaving}>
                  <Plus size={16} /> Save Note
                </button>
              </form>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {notes.map(note => (
                  <div key={note._id || note.id} style={{ padding: '12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--glass-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <h4 style={{ fontSize: '0.88rem', fontWeight: '700', color: 'var(--primary)' }}>{note.title}</h4>
                      <button onClick={() => handleDeleteNote(note._id || note.id)} style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer' }}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-main)' }}>{note.content}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'resources' && <StudyResources session={session} />}
        </div>
      </div>
    </div>
  );
}
