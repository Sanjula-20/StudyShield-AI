import React, { useEffect, useState } from 'react';
import { Sparkles, ArrowRight } from 'lucide-react';
import StudyMark from '../components/StudyMark';

export default function SplashScreen({ onGetStarted }) {
  const [animating, setAnimating] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimating(false);
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '40px 24px 32px 24px',
      textAlign: 'center',
      background: 'radial-gradient(circle at 50% 30%, var(--primary-light) 0%, var(--bg-dark) 70%)'
    }}>
      <div style={{ margin: 'auto 0', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div className="splash-logo" style={{
          width: '92px',
          height: '92px',
          borderRadius: '30px',
          background: 'linear-gradient(135deg, var(--button-bg), var(--button-end))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '24px',
          boxShadow: '0 10px 30px var(--primary-glow)'
        }}>
          <StudyMark size={46} />
        </div>

        <h1 style={{ fontSize: '2.5rem', fontWeight: '800', marginBottom: '8px', color: 'var(--text-main)' }}>
          StudyShield
        </h1>
        
        <p style={{ color: 'var(--text-muted)', fontSize: '1.05rem', maxWidth: '340px', lineHeight: '1.6', marginBottom: '16px', fontWeight: '500' }}>
          Intelligent Mobile Study & Distraction Shield
        </p>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '28px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <span className="badge badge-purple">Android Focus Mode</span>
          <span className="badge badge-purple">AI Tutor</span>
          <span className="badge badge-purple">Assessment</span>
        </div>
      </div>

      <button
        onClick={onGetStarted}
        className="btn btn-primary"
        style={{ width: '100%', minHeight: '54px', fontSize: '1.05rem', marginTop: 'auto', borderRadius: 'var(--radius-md)' }}
      >
        <span>Get Started & Learn</span>
        <ArrowRight size={20} />
      </button>
    </div>
  );
}
