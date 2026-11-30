import React, { useState, useEffect } from 'react';
import { Shield, Play, Flame, Clock, Award, BookOpen, ChevronRight } from 'lucide-react';
import { api } from '../api';
import { focusTimeMarks } from '../utils/focusTimeMarks';
import { SESSION_STATUS_BADGES, SESSION_STATUS_LABELS } from '../utils/sessionHistory';
import ClassroomScene from '../components/ClassroomScene';
import SessionPagination from '../components/SessionPagination';

const PAGE_SIZE = 5;

export default function DashboardView({ user, onStartSessionClick, onResumeActiveSession, onSessionCancelled }) {
  const [analytics, setAnalytics] = useState({
    totalFocusedTime: 0,
    sessionsCompleted: 0,
    streak: 0,
    averageScore: 0
  });
  const [activeSession, setActiveSession] = useState(null);
  const [topics, setTopics] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [sessionFilter, setSessionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    setLoading(true);
    setHistoryError('');
    try {
      const [analData, activeData, topicsData, sessionsData] = await Promise.all([
        api.getAnalytics().catch(() => ({ analytics: {} })),
        api.getActiveSession().catch(() => ({ session: null })),
        api.getTopicMastery().catch(() => ({ topics: [] })),
        api.getSessions().catch(() => { setHistoryError('Could not load session history.'); return { sessions: [] }; })
      ]);

      if (analData.analytics) setAnalytics(analData.analytics);
      if (activeData.session) setActiveSession(activeData.session);
      if (topicsData.topics) setTopics(topicsData.topics);
      if (sessionsData.sessions) setSessions(sessionsData.sessions);
    } catch (err) {
      console.error('Failed to load dashboard data', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredSessions = sessions.filter(session =>
    sessionFilter === 'ALL' || session.status === sessionFilter);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filteredSessions.length / PAGE_SIZE)));
  const pageSessions = filteredSessions.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="dashboard-layout">
      <ClassroomScene />
      {/* Welcome Banner */}
      <div className="glass-panel dashboard-welcome">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              <span className="badge badge-purple">Student Dashboard</span>
              <span className="badge badge-emerald">Focus Mode Active</span>
            </div>
            <h2 className="dashboard-title">
              Welcome Back, {user.name}!
            </h2>
            <p className="dashboard-welcome-copy">
              Eliminate smartphone distractions and verify learning with AI assessments.
            </p>
          </div>

          {activeSession ? (
            <div style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--glass-border-hover)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              flexWrap: 'wrap'
            }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--primary)', fontWeight: '800', textTransform: 'uppercase' }}>
                  Active Focus Session
                </div>
                <div style={{ fontSize: '1.05rem', fontWeight: '700' }}>{activeSession.topic}</div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={() => onResumeActiveSession(activeSession)} className="btn btn-primary" style={{ padding: '8px 16px' }}>
                  Resume <ChevronRight size={18} />
                </button>
                <button
                  onClick={async () => {
                    try {
                      const cleanId = activeSession._id || activeSession.id;
                      await api.cancelSession(cleanId, 0);
                      localStorage.removeItem('studyshield_active_session');
                      onSessionCancelled?.();
                      setActiveSession(null);
                    } catch (err) {
                      console.error('Failed to cancel active session', err);
                    }
                  }}
                  className="btn btn-secondary"
                  style={{ padding: '8px 12px', fontSize: '0.82rem', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.3)' }}
                >
                  End Session
                </button>
              </div>
            </div>
          ) : (
            <button onClick={onStartSessionClick} className="btn btn-secondary dashboard-start">
              <Play size={20} /> Start Focus Study Session
            </button>
          )}
        </div>
      </div>

      {/* Hero Stats Cards (4 Columns on Desktop, 2 Columns on Mobile) */}
      <div className="dashboard-metrics">
        <div className="glass-panel dashboard-metric">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary)', lineHeight: 1.35 }}>
            <Clock size={18} />
            <span style={{ fontSize: '0.8rem', fontWeight: '650' }}>Focused Time</span>
          </div>
          <div className="dashboard-metric-value">
            {analytics.totalFocusedTime || 0} <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>mins</span>
          </div>
        </div>

        <div className="glass-panel dashboard-metric">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--amber)', lineHeight: 1.35 }}>
            <Flame size={18} />
            <span style={{ fontSize: '0.8rem', fontWeight: '650' }}>Study Streak</span>
          </div>
          <div className="dashboard-metric-value">
            {analytics.streak || 0} <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>days</span>
          </div>
        </div>

        <div className="glass-panel dashboard-metric">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--emerald)', lineHeight: 1.35 }}>
            <BookOpen size={18} />
            <span style={{ fontSize: '0.8rem', fontWeight: '650' }}>Sessions</span>
          </div>
          <div className="dashboard-metric-value">
            {analytics.sessionsCompleted || 0}
          </div>
        </div>

        <div className="glass-panel dashboard-metric">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent)', lineHeight: 1.35 }}>
            <Award size={18} />
            <span style={{ fontSize: '0.8rem', fontWeight: '650' }}>Avg Score</span>
          </div>
          <div className="dashboard-metric-value">
            {analytics.averageScore || 0}%
          </div>
        </div>
      </div>

      {/* Grid Section: Topic Mastery & Recent Sessions (2 Columns on Desktop, Stacked on Mobile) */}
      <div className="dashboard-columns">
        <div className="dashboard-left-column">
          {/* Topic Mastery Overview */}
          <div className="glass-panel dashboard-detail-panel" style={{ padding: '20px' }}>
            <div className="dashboard-panel-header">
              <h3>Topic Mastery Levels</h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>Outcome Verified</span>
            </div>

            {topics.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                No topic mastery scores yet. Complete your first focus session!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {topics.map(t => (
                  <div key={t._id || t.id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: '700', marginBottom: '4px' }}>
                      <span>{t.topic}</span>
                      <span style={{ color: 'var(--primary)' }}>{t.masteryScore}%</span>
                    </div>
                    <div style={{ width: '100%', height: '8px', background: 'rgba(255, 255, 255, 0.08)', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{
                        width: `${t.masteryScore}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, var(--primary) 0%, var(--accent) 100%)',
                        borderRadius: '4px'
                      }}></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Session Activity */}
        <div className="glass-panel dashboard-detail-panel" style={{ padding: '20px' }}>
          <div className="dashboard-panel-header">
            <h3>Session History</h3>
            <select aria-label="Filter dashboard sessions by status" className="input-field"
              style={{ width: 'auto', maxWidth: '57%' }} value={sessionFilter}
              onChange={event => { setSessionFilter(event.target.value); setPage(1); }}>
              <option value="ALL">All sessions</option>
              <option value="INTERRUPTED">Interrupted</option>
              <option value="INVALID">Invalid</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="COMPLETED">Completed</option>
              <option value="EARLY_COMPLETED">Completed early</option>
            </select>
          </div>

          {loading ? <p role="status">Loading session history…</p> : historyError ? (
            <div role="alert">
              <p>{historyError}</p>
              <button type="button" className="btn btn-secondary" onClick={loadDashboardData}>Retry</button>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No sessions match this filter.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {pageSessions.map(s => (
                <div
                  key={s._id || s.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--glass-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '6px 12px'
                  }}
                >
                  <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    <div style={{ fontWeight: '650', fontSize: '0.9rem' }}>{s.topic}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {s.actualDuration ?? 0} mins · Time marks {focusTimeMarks(s)}/10 · {new Date(s.createdAt).toLocaleDateString()}
                      {s.status === 'INVALID' && ` · ${s.violationCount ?? 3}/3 violations`}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`badge ${SESSION_STATUS_BADGES[s.status] || 'badge-purple'}`}>
                      {SESSION_STATUS_LABELS[s.status] || s.status}
                    </span>
                    {s.score != null && (
                      <div style={{ fontSize: '0.8rem', fontWeight: '800', color: 'var(--primary)', marginTop: '2px' }}>
                        {s.score}/100
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <SessionPagination page={currentPage} total={filteredSessions.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </div>
      </div>
    </div>
  );
}
