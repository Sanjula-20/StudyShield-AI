import React, { useState } from 'react';
import { Shield, Clock, BookOpen, Target, Lock, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { api } from '../api';

import { SESSION_STATUS_BADGES, SESSION_STATUS_LABELS } from '../utils/sessionHistory';

const AVAILABLE_APPS = [
  { id: 'Instagram', label: 'Instagram', domain: 'instagram.com', icon: '📷' },
  { id: 'YouTube', label: 'YouTube (Unrestricted)', domain: 'youtube.com', icon: '▶️' },
  { id: 'Snapchat', label: 'Snapchat', domain: 'snapchat.com', icon: '👻' },
  { id: 'Threads', label: 'Threads', domain: 'threads.net', icon: '🧵' }
];

export default function CreateSessionModal({ isOpen, onClose, onSessionStarted, onSessionCancelled }) {
  const [topic, setTopic] = useState('');
  const [subtopic, setSubtopic] = useState('');
  const [learningGoal, setLearningGoal] = useState('');
  const [knowledgeLevel, setKnowledgeLevel] = useState('Beginner');
  const [plannedDuration, setPlannedDuration] = useState(45);
  const [selectedApps, setSelectedApps] = useState(['Instagram', 'YouTube', 'Snapchat', 'Threads']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [existingActiveSession, setExistingActiveSession] = useState(null);
  const [recentSessions, setRecentSessions] = useState(null);
  const [recentError, setRecentError] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);

  React.useEffect(() => {
    if (isOpen) {
      api.getActiveSession()
        .then(res => {
          if (res.session) setExistingActiveSession(res.session);
          else setExistingActiveSession(null);
        })
        .catch(() => setExistingActiveSession(null));
    }
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setRecentSessions(null);
    setRecentError(false);
    api.getHistory('CANCELLED_OR_INTERRUPTED', '', { limit: 3, sort: 'ended' })
      .then(({ history }) => {
        if (active) setRecentSessions(history || []);
      })
      .catch(() => {
        if (active) setRecentError(true);
      });
    return () => { active = false; };
  }, [isOpen, historyRevision]);

  if (!isOpen) return null;

  const toggleApp = (appId) => {
    if (selectedApps.includes(appId)) {
      setSelectedApps(selectedApps.filter(id => id !== appId));
    } else {
      setSelectedApps([...selectedApps, appId]);
    }
  };

  const handleCloseExistingSession = async () => {
    if (!existingActiveSession) return;
    setLoading(true);
    try {
      const sessId = existingActiveSession._id || existingActiveSession.id;
      await api.cancelSession(sessId, 0);
      localStorage.removeItem('studyshield_active_session');
      onSessionCancelled?.();
      setExistingActiveSession(null);
      setHistoryRevision(value => value + 1);
      setError('');
    } catch (err) {
      setError('Failed to close active session. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleStartSession = async () => {
    if (!topic || !plannedDuration) {
      setError('Please provide a topic and planned study duration.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const data = await api.createSession({
        topic,
        subtopic,
        learningGoal,
        knowledgeLevel,
        plannedDuration,
        blockedApps: selectedApps,
        blockedWebsites: ['instagram.com', 'youtube.com', 'snapchat.com', 'threads.net', 'tiktok.com', 'facebook.com', 'twitter.com']
      });
      onSessionStarted(data.session);
      onClose();
    } catch (err) {
      if (err.session) setExistingActiveSession(err.session);
      setError(err.message || 'Failed to start Focus Mode study session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(15, 23, 42, 0.75)',
      backdropFilter: 'blur(16px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: '20px'
    }}>
      <div className="glass-panel" style={{
        maxWidth: '880px',
        width: '100%',
        maxHeight: '92vh',
        overflowY: 'auto',
        padding: '32px',
        position: 'relative',
        background: 'var(--bg-card)',
        border: '1px solid var(--glass-border)',
        boxShadow: 'var(--shadow-hover)',
        borderRadius: '24px',
        color: 'var(--text-main)'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '22px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              background: 'var(--primary-light)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid var(--glass-border-hover)'
            }}>
              <Shield size={28} color="var(--primary)" />
            </div>
            <div>
              <h3 style={{ fontSize: '1.45rem', fontWeight: '800', margin: 0, color: 'var(--text-main)' }}>Configure Focus Study Session</h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>Set your learning goal and distraction restriction rules</p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '6px' }}>
            <X size={26} />
          </button>
        </div>

        {existingActiveSession && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '14px',
            padding: '16px 20px',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
            <div>
              <div style={{ fontSize: '0.92rem', fontWeight: '800', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={18} /> Active Focus Session Found ({existingActiveSession.topic})
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Close the current active session to start a new one, or resume your current focus session.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '8px 14px', fontSize: '0.82rem', background: 'rgba(239, 68, 68, 0.2)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.4)' }}
                onClick={handleCloseExistingSession}
                disabled={loading}
              >
                Close Active Session
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '8px 14px', fontSize: '0.82rem' }}
                onClick={() => {
                  onSessionStarted(existingActiveSession);
                  onClose();
                }}
              >
                Resume Session
              </button>
            </div>
          </div>
        )}

        {error && !existingActiveSession && (
          <div style={{
            background: 'rgba(251, 113, 133, 0.15)',
            border: '1px solid rgba(251, 113, 133, 0.4)',
            color: '#e11d48',
            padding: '12px 16px',
            borderRadius: '10px',
            fontSize: '0.88rem',
            marginBottom: '20px',
            fontWeight: '600'
          }}>
            {error}
          </div>
        )}

        {/* 2-Column Form Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '24px', marginBottom: '24px' }}>
          {/* LEFT COLUMN: Study Metadata */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Topic Selector / Input */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Study Topic *
              </label>
              <input
                type="text"
                className="input-field"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Data Structures & Algorithms"
              />
              <section style={{ marginTop: '12px' }} aria-label="Recent cancelled or interrupted sessions">
                <h4 style={{ margin: '0 0 6px', fontSize: '0.8rem' }}>Recent cancelled or interrupted sessions</h4>
                {recentError ? (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Could not load sessions.{' '}
                    <button type="button" className="btn btn-secondary" onClick={() => setHistoryRevision(value => value + 1)}>Retry</button>
                  </div>
                ) : !recentSessions ? (
                  <div role="status" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Loading recent sessions…</div>
                ) : recentSessions.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>No cancelled or interrupted sessions yet.</div>
                ) : (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {recentSessions.map(session => (
                      <button type="button" className="btn btn-secondary" key={session._id || session.id}
                        style={{ display: 'grid', textAlign: 'left', justifyContent: 'start', gap: '2px', padding: '8px 10px', whiteSpace: 'normal' }}
                        onClick={() => {
                          setTopic(session.topic);
                          setSubtopic(session.subtopic || '');
                          setLearningGoal(session.learningGoal || '');
                          setKnowledgeLevel(session.knowledgeLevel || 'Beginner');
                          setPlannedDuration(session.plannedDuration);
                        }}>
                        <span>{session.topic}{session.subtopic && ` · ${session.subtopic}`}</span>
                        <small style={{ color: 'var(--text-muted)' }}>
                          <span className={`badge ${SESSION_STATUS_BADGES[session.status]}`}>{SESSION_STATUS_LABELS[session.status]}</span>
                          {' · '}{new Date(session.endTime || session.updatedAt || session.createdAt).toLocaleDateString()}
                        </small>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Subtopic */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Subtopic (Optional)
              </label>
              <input
                type="text"
                className="input-field"
                value={subtopic}
                onChange={(e) => setSubtopic(e.target.value)}
                placeholder="e.g. Binary Search Trees & Balancing"
              />
            </div>

            {/* Learning Goal */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Learning Goal / Objective
              </label>
              <input
                type="text"
                className="input-field"
                value={learningGoal}
                onChange={(e) => setLearningGoal(e.target.value)}
                placeholder="e.g. Understand insertion, deletion, and AVL tree rotations"
              />
            </div>

            {/* Knowledge Level */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Knowledge Level
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {['Beginner', 'Intermediate', 'Advanced'].map(lvl => {
                  const isSel = knowledgeLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setKnowledgeLevel(lvl)}
                      style={{
                        padding: '8px 4px',
                        fontSize: '0.82rem',
                        fontWeight: '700',
                        borderRadius: '10px',
                        background: isSel ? 'var(--primary)' : 'var(--bg-surface)',
                        border: `1px solid ${isSel ? 'var(--primary)' : 'var(--glass-border)'}`,
                        color: isSel ? '#ffffff' : 'var(--text-main)',
                        cursor: 'pointer',
                        boxShadow: isSel ? '0 0 10px var(--primary-glow)' : 'none'
                      }}
                    >
                      {lvl}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Duration & App Restrictions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Planned Duration */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Session Duration (Minutes) *
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}>
                {[15, 30, 45, 60, 90, 120].map(mins => {
                  const isSel = plannedDuration === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setPlannedDuration(mins)}
                      style={{
                        padding: '9px 2px',
                        fontSize: '0.85rem',
                        fontWeight: '700',
                        borderRadius: '10px',
                        background: isSel ? 'var(--primary)' : 'var(--bg-surface)',
                        border: `1px solid ${isSel ? 'var(--primary)' : 'var(--glass-border)'}`,
                        color: isSel ? '#ffffff' : 'var(--text-main)',
                        cursor: 'pointer',
                        boxShadow: isSel ? '0 0 12px var(--primary-glow)' : 'none'
                      }}
                    >
                      {mins}m
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Application Restriction Picker */}
            <div>
              <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-main)' }}>
                Select Apps to Restrict During Session:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
                {AVAILABLE_APPS.map(app => {
                  const isSelected = selectedApps.includes(app.id);
                  return (
                    <label
                      key={app.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        background: isSelected ? 'var(--primary-light)' : 'var(--bg-surface)',
                        border: `1px solid ${isSelected ? 'var(--primary)' : 'var(--glass-border)'}`,
                        cursor: 'pointer',
                        transition: '0.2s ease'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleApp(app.id)}
                        style={{ width: '18px', height: '18px', accentColor: 'var(--primary)', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '1.25rem' }}>{app.icon}</span>
                      <div>
                        <div style={{ fontSize: '0.88rem', fontWeight: '700', color: 'var(--text-main)' }}>{app.label}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--primary)' }}>{app.domain}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Android Permissions Status Indicator */}
            <div style={{
              background: 'rgba(5, 150, 105, 0.1)',
              border: '1px solid rgba(5, 150, 105, 0.3)',
              padding: '12px 14px',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              marginTop: 'auto'
            }}>
              <CheckCircle2 size={20} color="#059669" />
              <div style={{ fontSize: '0.8rem', color: 'var(--text-main)' }}>
                <span style={{ fontWeight: '700', color: '#059669' }}>Android Focus Mode Ready:</span> Usage Access & Overlay Permissions active.
              </div>
            </div>
          </div>
        </div>

        {/* Submit CTA */}
        <button
          onClick={handleStartSession}
          className="btn btn-primary"
          style={{
            width: '100%',
            padding: '16px',
            fontSize: '1.05rem',
            fontWeight: '800',
            borderRadius: '14px'
          }}
          disabled={loading}
        >
          {loading ? 'Initializing Focus Mode...' : 'Start Focus Mode Study Session'}
        </button>
      </div>
    </div>
  );
}
