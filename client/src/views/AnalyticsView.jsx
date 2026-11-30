import React, { useState, useEffect } from 'react';
import { BookOpen, Clock, Flame, AlertTriangle, CheckCircle, AlertCircle } from 'lucide-react';
import { api } from '../api';
import { focusTimeMarks } from '../utils/focusTimeMarks';
import { SESSION_STATUS_BADGES, SESSION_STATUS_LABELS } from '../utils/sessionHistory';
import SessionPagination from '../components/SessionPagination';

const PAGE_SIZE = 10;
const sessionTime = session => new Date(session.createdAt || session.startTime).getTime() || 0;
const actualDuration = session => session.actualDuration ?? 0;

const historySorts = {
  latest: ['Newest first', (a, b) => sessionTime(b) - sessionTime(a)],
  oldest: ['Oldest first', (a, b) => sessionTime(a) - sessionTime(b)],
  timeMarks: ['Highest time marks', (a, b) => focusTimeMarks(b) - focusTimeMarks(a)],
  longest: ['Longest duration', (a, b) => actualDuration(b) - actualDuration(a)],
  shortest: ['Shortest duration', (a, b) => actualDuration(a) - actualDuration(b)],
  topic: ['Topic A–Z', (a, b) => a.topic.localeCompare(b.topic)],
  score: ['Highest score', (a, b) => (b.score ?? -1) - (a.score ?? -1)],
  lowestScore: ['Lowest score', (a, b) => (a.score ?? Infinity) - (b.score ?? Infinity)]
};

export default function AnalyticsView() {
  const [history, setHistory] = useState([]);
  const [analytics, setAnalytics] = useState({});
  const [loading, setLoading] = useState(true);
  const [timeRange, setTimeRange] = useState('all'); // 'all', 'today', 'week', 'month'
  const [historyFilter, setHistoryFilter] = useState('ALL');
  const [historySort, setHistorySort] = useState('latest');
  const [loadError, setLoadError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [historyRes, analRes] = await Promise.all([
        api.getHistory(),
        api.getAnalytics()
      ]);
      setHistory(historyRes.history || []);
      setAnalytics(analRes.analytics || {});
    } catch (err) {
      setLoadError(err.message || 'Could not load progress.');
    } finally {
      setLoading(false);
    }
  };

  const term = searchTerm.trim().toLowerCase();
  const filteredHistory = history
    .filter(session => (historyFilter === 'ALL' || session.status === historyFilter) &&
      [session.topic, session.subtopic].some(text => text?.toLowerCase().includes(term)))
    .sort(historySorts[historySort][1]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE)));
  const pageSessions = filteredHistory.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function filterHistory(status) {
    setHistoryFilter(status);
    setPage(1);
  }

  const formatMinutes = (mins) => {
    if (!mins || mins === 0) return '0m';
    const hours = Math.floor(mins / 60);
    const remainder = mins % 60;
    if (hours > 0) {
      return `${hours}h ${remainder > 0 ? remainder + 'm' : ''}`;
    }
    return `${mins}m`;
  };

  const getFocusedTimeForRange = () => {
    switch (timeRange) {
      case 'today': return analytics.dailyFocusedTime || 0;
      case 'week': return analytics.weeklyFocusedTime || 0;
      case 'month': return analytics.monthlyFocusedTime || 0;
      default: return analytics.totalFocusedTime || 0;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%' }}>
      {/* Header & Focus Time Controls */}
      <div className="glass-panel glass-glow" style={{ padding: '18px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <div>
            <span className="badge badge-purple" style={{ marginBottom: '4px' }}>
              Progress & Analytics
            </span>
            <h2 style={{ fontSize: '1.4rem', fontWeight: '800', margin: 0 }}>
              Study Performance
            </h2>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: '800' }}>Overall Avg</div>
            <div style={{ fontSize: '1.8rem', fontWeight: '800', color: 'var(--primary)', fontFamily: 'var(--font-heading)' }}>
              {analytics.averageScore || 0}%
            </div>
          </div>
        </div>

        {/* Time Filter Pills */}
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
          {[
            { id: 'all', label: 'All-Time' },
            { id: 'today', label: 'Today' },
            { id: 'week', label: '7 Days' },
            { id: 'month', label: '30 Days' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setTimeRange(tab.id)}
              className="btn btn-secondary"
              style={{
                padding: '4px 10px',
                fontSize: '0.72rem',
                borderRadius: 'var(--radius-full)',
                background: timeRange === tab.id ? 'var(--primary)' : 'rgba(255, 255, 255, 0.06)',
                color: timeRange === tab.id ? '#000' : 'var(--text-main)',
                fontWeight: timeRange === tab.id ? '800' : '600',
                border: 'none',
                minHeight: '28px'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Metrics Summary Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
        {/* Focused Time */}
        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--primary)', fontSize: '0.75rem', fontWeight: '700' }}>
            <Clock size={14} /> Focused Time
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>
            {formatMinutes(getFocusedTimeForRange())}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
            {timeRange === 'all' ? 'Total accumulated' : `Focus during ${timeRange}`}
          </div>
        </div>

        {/* Study Streak */}
        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#f59e0b', fontSize: '0.75rem', fontWeight: '700' }}>
            <Flame size={14} /> Daily Streak
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>
            {analytics.streak || 0} Days
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
            Consecutive study days
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--rose, #e11d48)', fontSize: '0.75rem', fontWeight: '700' }}>
            <AlertTriangle size={14} /> Invalid Sessions
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>{analytics.invalidSessions || 0}</div>
        </div>

        {/* Sessions Completed */}
        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#10b981', fontSize: '0.75rem', fontWeight: '700' }}>
            <CheckCircle size={14} /> Completed
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>
            {analytics.completedSessions || 0}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
            {analytics.earlyCompletedSessions || 0} early completed
          </div>
        </div>

        {/* Interrupted Sessions */}
        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amber)', fontSize: '0.75rem', fontWeight: '700' }}>
            <AlertCircle size={14} /> Interrupted
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>
            {analytics.interruptedSessions || 0}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ color: 'var(--accent)', fontSize: '0.75rem', fontWeight: '700' }}>Cancelled</div>
          <div style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)' }}>
            {analytics.cancelledSessions || 0}
          </div>
        </div>
      </div>

      {/* History Log */}
      <div id="session-history" className="glass-panel" style={{ padding: '16px', scrollMarginTop: '95px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
              <BookOpen size={18} color="var(--accent)" /> Session History
            </h3>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <label style={{ flex: '1 1 150px', fontSize: '0.8rem' }}>Search
              <input type="search" placeholder="Topic or subtopic" value={searchTerm}
                onChange={event => { setSearchTerm(event.target.value); setPage(1); }} className="input-field" />
            </label>
            <label style={{ flex: '1 1 130px', fontSize: '0.8rem' }}>Status
              <select value={historyFilter} onChange={event => filterHistory(event.target.value)} className="input-field">
                <option value="ALL">All sessions</option>
                {Object.entries(SESSION_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label style={{ flex: '1 1 140px', fontSize: '0.8rem' }}>Sort by
              <select value={historySort} onChange={event => { setHistorySort(event.target.value); setPage(1); }} className="input-field">
                {Object.entries(historySorts).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>

        {loading ? <p role="status">Loading session history…</p> : loadError ? (
          <div role="alert">
            <p>{loadError}</p>
            <button type="button" className="btn btn-secondary" onClick={loadData}>Retry</button>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            No sessions match the current filter.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {pageSessions.map(s => {
              return (
                <div
                  key={s._id || s.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <div style={{ overflow: 'hidden', paddingRight: '8px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.topic}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      Actual: {actualDuration(s)}m · Planned: {s.plannedDuration}m
                      {s.status === 'INVALID' && ` · ${s.violationCount ?? 3}/3 violations`}
                    </div>
                    {s.subtopic && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{s.subtopic}</div>}
                    {s.learningGoal && (
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '220px' }}>
                        Goal: {s.learningGoal}
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <span className={`badge ${SESSION_STATUS_BADGES[s.status] || 'badge-purple'}`}>
                      {SESSION_STATUS_LABELS[s.status] || s.status}
                    </span>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Time marks: {focusTimeMarks(s)}/10
                    </div>
                    {s.score !== undefined && s.score !== null && (
                      <div style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--primary)', marginTop: '2px' }}>
                        {s.quizTotal ? `Quiz marks: ${s.quizMarks}/${s.quizTotal} (${s.score}%)` : `Assessment: ${s.score}%`}
                      </div>
                    )}
                    <div style={{ fontSize: '0.65rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                      {new Date(s.createdAt || s.startTime).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <SessionPagination page={currentPage} total={filteredHistory.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </div>
    </div>
  );
}
