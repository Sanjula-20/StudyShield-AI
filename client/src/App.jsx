import StudyCompanion from './components/StudyCompanion';
import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import MobileBottomNav from './components/MobileBottomNav';
import SplashScreen from './views/SplashScreen';
import AuthView from './views/AuthView';
import DashboardView from './views/DashboardView';
import FocusModeView from './views/FocusModeView';
import AssessmentView from './views/AssessmentView';
import AnalyticsView from './views/AnalyticsView';
import ProfileView from './views/ProfileView';
import CreateSessionModal from './components/CreateSessionModal';
import { api, getStoredToken, removeStoredToken } from './api';

export default function App() {
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset'));
  const [showSplash, setShowSplash] = useState(true);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isPhoneFrame, setIsPhoneFrame] = useState(false);
  const [cancellation, setCancellation] = useState(0);
  const showCancellation = () => setCancellation(previous => previous + 1);
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard' | 'analytics' | 'profile'
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Active Session / Assessment States
  const [currentSession, setCurrentSession] = useState(null);
  const [assessmentSession, setAssessmentSession] = useState(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.hash.slice(1)).has('reset')) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    checkAuth();
  }, []);

  const checkAuth = async () => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const data = await api.getMe();
      setUser(data.user);

      // Check if active session running (Backend API or LocalStorage persistence)
      const activeRes = await api.getActiveSession();
      if (activeRes.session) {
        setCurrentSession(activeRes.session);
      } else {
        const storedLocal = localStorage.getItem('studyshield_active_session');
        if (storedLocal) {
          try {
            const parsed = JSON.parse(storedLocal);
            if (parsed && (parsed.sessionId || parsed._id || parsed.id)) {
              setCurrentSession(parsed);
            }
          } catch (e) {
            console.error('Failed to parse local active session', e);
          }
        }
      }
    } catch (err) {
      console.error('Auth verification failed', err);
      removeStoredToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      const activeLocal = localStorage.getItem('studyshield_active_session');
      let localSessId = null;
      if (activeLocal) {
        try {
          const parsed = JSON.parse(activeLocal);
          localSessId = parsed.sessionId || parsed._id || parsed.id;
        } catch (e) {}
      }
      const activeId = currentSession ? (currentSession._id || currentSession.id) : localSessId;
      if (activeId) {
        await api.cancelSession(activeId, 0).catch(err => console.error('Failed to cancel active session on logout:', err));
      }
    } catch (err) {
      console.error('Logout session cleanup error:', err);
    } finally {
      localStorage.removeItem('studyshield_active_session');
      removeStoredToken();
      setUser(null);
      setCancellation(0);
      setCurrentSession(null);
      setAssessmentSession(null);
    }
  };

  const handleSessionStarted = (session) => {
    setCurrentSession(session);
    setAssessmentSession(null);
  };

  const handleSessionCompleted = (completedSession) => {
    setAssessmentSession(completedSession);
    setCurrentSession(null);
  };

  const handleCancelSession = async (sessionId, actualDuration) => {
    localStorage.removeItem('studyshield_active_session');
    try {
      const cleanId = typeof sessionId === 'object' ? (sessionId._id || sessionId.id) : sessionId;
      await api.cancelSession(cleanId, actualDuration);
      showCancellation();
      setCurrentSession(null);
      setActiveTab('dashboard');
    } catch (err) {
      console.error('Failed to cancel session', err);
      setCurrentSession(null);
      setActiveTab('dashboard');
    }
  };

  const handleAssessmentComplete = () => {
    setAssessmentSession(null);
    setActiveTab('dashboard');
  };

  const handleReturnToStudy = (session) => {
    setAssessmentSession(null);
    setCurrentSession(session);
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--bg-dark)' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '18px', background: 'linear-gradient(135deg, var(--button-bg), var(--button-end))', margin: '0 auto 16px auto', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 25px var(--primary-glow)' }}>
            🛡️
          </div>
          <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>Loading StudyShield Workspace...</div>
        </div>
      </div>
    );
  }

  // Show Splash Screen on first launch if not logged in
  if (showSplash && !user && !resetToken) {
    return <SplashScreen onGetStarted={() => setShowSplash(false)} />;
  }

  // Content Renderer
  const renderMainContent = () => {
    if (!user || resetToken) {
      return (
        <AuthView resetToken={resetToken} onAuthSuccess={(usr) => { setUser(usr); setShowSplash(false); }}
          onResetDone={changed => {
            setResetToken(null);
            setShowSplash(false);
            if (changed) {
              removeStoredToken();
              localStorage.removeItem('studyshield_active_session');
              setUser(null);
              setCurrentSession(null);
              setAssessmentSession(null);
            }
          }} />
      );
    }

    if (assessmentSession) {
      return (
        <AssessmentView
          session={assessmentSession}
          onAssessmentComplete={handleAssessmentComplete}
          onReturnToStudy={handleReturnToStudy}
        />
      );
    }

    if (currentSession) {
      return (
        <FocusModeView
          session={currentSession}
          onSessionCompleted={handleSessionCompleted}
          onCancelSession={handleCancelSession}
          onFocusEnded={() => {
            localStorage.removeItem('studyshield_active_session');
            setCurrentSession(null);
            setActiveTab('analytics');
          }}
          isPhoneFrame={isPhoneFrame}
        />
      );
    }

    if (activeTab === 'analytics') {
      return <AnalyticsView />;
    }

    if (activeTab === 'profile') {
      return <ProfileView key={user.id} user={user} onLogout={handleLogout}
        onProfileSaved={updated => setUser(current => current?.id === updated.id ? updated : current)} />;
    }

    return (
      <DashboardView
        user={user}
        onStartSessionClick={() => setIsCreateModalOpen(true)}
        onResumeActiveSession={(session) => setCurrentSession(session)}
        onSessionCancelled={showCancellation}
      />
    );
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar
        user={user}
        isPhoneFrame={isPhoneFrame}
        setIsPhoneFrame={setIsPhoneFrame}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        profileDisabled={Boolean(currentSession || assessmentSession || resetToken)}
      />

      {/* Main Container */}
      {isPhoneFrame ? (
        <div className="phone-chassis-container">
          <div className="phone-chassis">
            <div className="phone-notch"></div>
            <div className="phone-screen-content" style={{ padding: '16px', paddingBottom: '70px' }}>
              {renderMainContent()}
            </div>
            {user && !currentSession && !assessmentSession && (
              <MobileBottomNav
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                onStartFocusClick={() => setIsCreateModalOpen(true)}
                hasActiveSession={!!currentSession}
              />
            )}
          </div>
        </div>
      ) : (
        <main style={{ flex: 1, padding: '24px 20px', width: '100%', minWidth: 0, paddingBottom: user && !currentSession && !assessmentSession ? '40px' : '20px' }}>
          {renderMainContent()}
        </main>
      )}

      {user && !resetToken && (
        <StudyCompanion cancellation={cancellation}
          enabled={!isCreateModalOpen && !assessmentSession && (Boolean(currentSession) || activeTab === 'dashboard')} />
      )}

      <CreateSessionModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSessionStarted={handleSessionStarted}
        onSessionCancelled={showCancellation}
      />
    </div>
  );
}
