import React, { useState, useEffect } from 'react';
import { Smartphone, Monitor, UserRound, Sun, Moon } from 'lucide-react';
import StudyMark from './StudyMark';

export default function Navbar({ user, isPhoneFrame, setIsPhoneFrame, activeTab, setActiveTab, profileDisabled }) {
  const [theme, setTheme] = useState(() => localStorage.getItem('studyshield_theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('studyshield_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <header className="glass-panel app-navbar">
      <div className="app-navbar-layout">
        <div className="app-brand">
          <div className="app-brand-icon"><StudyMark size={22} /></div>
          <div>
            <h1>StudyShield</h1>
            <span lang="ta">கவனத்தின் குரல்</span>
          </div>
        </div>

        {/* Center Nav Pills (Desktop / Wide screens) */}
        {user && !isPhoneFrame && (
          <nav className="app-navbar-links" aria-label="Main navigation">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`btn ${activeTab === 'dashboard' ? 'btn-primary' : 'btn-secondary'}`}
            >
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`btn ${activeTab === 'analytics' ? 'btn-primary' : 'btn-secondary'}`}
            >
              Progress & Mastery
            </button>
          </nav>
        )}

        {/* Mode Switchers & User Controls */}
        <div className="app-navbar-actions">
          {/* Calm Theme Switcher Button */}
          <button
            onClick={toggleTheme}
            className="btn btn-secondary app-navbar-icon"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          >
            {theme === 'dark' ? <Sun size={18} color="#fbbf24" /> : <Moon size={18} color="var(--olive)" />}
          </button>

          {/* Phone Frame Toggle */}
          <button
            onClick={() => setIsPhoneFrame(!isPhoneFrame)}
            className="btn btn-secondary app-navbar-view"
            aria-label={isPhoneFrame ? 'Switch to full view' : 'Switch to phone view'}
          >
            {isPhoneFrame ? <Monitor size={16} /> : <Smartphone size={16} />}
            <span>{isPhoneFrame ? 'Full View' : 'Phone View'}</span>
          </button>

          {user && (
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`btn app-navbar-icon ${activeTab === 'profile' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ borderRadius: '50%' }}
              aria-label="Open profile"
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              title={profileDisabled ? 'Finish your focus session or assessment to open your profile' : 'Profile'}
              disabled={profileDisabled}
            >
              <UserRound size={19} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
