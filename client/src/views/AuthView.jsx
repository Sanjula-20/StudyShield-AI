import { useEffect, useRef, useState } from 'react';
import StudyMark from '../components/StudyMark';
import { api, setStoredToken } from '../api';
import './AuthView.css';

const rememberedEmailKey = 'studyshield_remembered_email';
let googleScript;

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!googleScript) {
    googleScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      const fail = () => {
        script.remove();
        googleScript = undefined;
        reject(new Error('Google sign-in could not load. Refresh to try again.'));
      };
      script.onload = () => {
        if (window.google?.accounts?.id) resolve(window.google.accounts.id);
        else fail();
      };
      script.onerror = fail;
      document.head.appendChild(script);
    });
  }
  return googleScript;
}

function GoogleButton({ clientId, onCredential, onError }) {
  const container = useRef(null);
  const callbacks = useRef({ onCredential, onError });
  callbacks.current = { onCredential, onError };

  useEffect(() => {
    if (!clientId) return;
    let active = true;
    const target = container.current;
    loadGoogle().then(google => {
      if (!active) return;
      google.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          if (active) callbacks.current.onCredential(credential);
        }
      });
      google.renderButton(target, { theme: 'outline', size: 'large', text: 'continue_with' });
    }).catch(error => {
      if (active) callbacks.current.onError(error.message);
    });

    return () => {
      active = false;
      target.replaceChildren();
    };
  }, [clientId]);

  return <div className="auth-google" ref={container} />;
}

const titles = {
  login: 'Welcome back',
  register: 'Create your account',
  'google-register': 'Complete your profile',
  forgot: 'Forgot your password?',
  reset: 'Choose a new password',
  link: 'Link your Google account'
};

export default function AuthView({ onAuthSuccess, resetToken, onResetDone }) {
  const [step, setStep] = useState('login');
  const mode = resetToken ? 'reset' : step;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [institution, setInstitution] = useState('');
  const [program, setProgram] = useState('');
  const [bio, setBio] = useState('');
  const [email, setEmail] = useState(() => localStorage.getItem(rememberedEmailKey) || '');
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem(rememberedEmailKey)));
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [googleToken, setGoogleToken] = useState('');
  const [googleClientId, setGoogleClientId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    api.getAuthOptions().then(data => {
      if (active) setGoogleClientId(data.googleClientId);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  function changeMode(next) {
    setStep(next);
    setPassword('');
    setConfirmation('');
    setGoogleToken('');
    setError('');
    setNotice('');
  }

  function completeAuth(data) {
    setStoredToken(data.token, rememberMe);
    if (rememberMe) localStorage.setItem(rememberedEmailKey, data.user.email);
    else localStorage.removeItem(rememberedEmailKey);
    onAuthSuccess(data.user);
  }

  async function authenticateWithGoogle(credential, linkPassword, profile) {
    if (!credential || pending.current) return;
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      completeAuth(await api.googleLogin(credential, rememberMe, linkPassword, profile));
    } catch (err) {
      if (err.code === 'GOOGLE_PROFILE_REQUIRED') {
        setGoogleToken(credential);
        setStep('google-register');
      } else if (err.code === 'LINK_PASSWORD_REQUIRED') {
        setGoogleToken(credential);
        setPassword('');
        setStep('link');
        if (linkPassword) setError(err.message);
      } else {
        if (!profile) changeMode('login');
        setError(err.message);
      }
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (pending.current) return;
    if (mode === 'google-register') {
      await authenticateWithGoogle(googleToken, undefined, { name, phone, institution, program, bio });
      return;
    }
    if (mode === 'link') {
      await authenticateWithGoogle(googleToken, password);
      return;
    }
    if (mode === 'reset' && password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    pending.current = true;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'forgot') {
        const result = await api.forgotPassword(email);
        setNotice(result.message);
      } else if (mode === 'reset') {
        const result = await api.resetPassword(resetToken, password);
        changeMode('login');
        setNotice(result.message);
        onResetDone(true);
      } else {
        const result = mode === 'register'
          ? await api.register({ name, email, password, rememberMe, phone, institution, program, bio })
          : await api.login(email, password, rememberMe);
        completeAuth(result);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  function backToLogin() {
    setName('');
    setPhone('');
    setInstitution('');
    setProgram('');
    setBio('');
    changeMode('login');
    if (resetToken) onResetDone(false);
  }

  const canUseGoogle = mode === 'login' || mode === 'register';
  const newPassword = mode === 'register' || mode === 'reset';
  const buttonText = {
    login: 'Sign in',
    register: 'Create account',
    'google-register': 'Create account',
    forgot: 'Send reset link',
    reset: 'Save new password',
    link: 'Link account'
  };

  return (
    <section className="auth-card glass-panel glass-glow" aria-labelledby="auth-title">
      <div className="auth-icon"><StudyMark size={28} /></div>
      <h2 id="auth-title">{titles[mode]}</h2>
      {mode === 'login' && <p className="auth-intro">Sign in to your StudyShield workspace.</p>}
      {mode === 'forgot' && <p className="auth-intro">Enter your account email to request a reset link.</p>}
      {mode === 'link' && <p className="auth-intro">Confirm your StudyShield password to keep your existing account and study history.</p>}

      {error && <p className="auth-message auth-error" role="alert">{error}</p>}
      {notice && <p className="auth-message" role="status">{notice}</p>}

      <form className="auth-form" onSubmit={handleSubmit}>
        {(mode === 'register' || mode === 'google-register') && (
          <>
            <label>Full name
              <input className="input-field" autoComplete="name" value={name} onChange={e => setName(e.target.value)} maxLength={100} required />
            </label>
            <label>Phone number
              <input type="tel" className="input-field" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={32} required />
            </label>
            <label>School or college (optional)
              <input className="input-field" autoComplete="organization" value={institution} onChange={e => setInstitution(e.target.value)} maxLength={120} />
            </label>
            <label>Course or program (optional)
              <input className="input-field" value={program} onChange={e => setProgram(e.target.value)} maxLength={120} />
            </label>
            <label>About me (optional)
              <textarea className="input-field" value={bio} onChange={e => setBio(e.target.value)} maxLength={500} rows={3} />
            </label>
          </>
        )}
        {(canUseGoogle || mode === 'forgot') && (
          <label>Email address
            <input type="email" className="input-field" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} required />
          </label>
        )}
        {mode !== 'forgot' && mode !== 'google-register' && (
          <label>{mode === 'reset' ? 'New password' : 'Password'}
            <input type="password" className="input-field" autoComplete={newPassword ? 'new-password' : 'current-password'}
              value={password} onChange={e => setPassword(e.target.value)} minLength={newPassword ? 8 : undefined} required />
          </label>
        )}
        {mode === 'reset' && (
          <label>Confirm new password
            <input type="password" className="input-field" autoComplete="new-password" value={confirmation}
              onChange={e => setConfirmation(e.target.value)} required />
          </label>
        )}
        {(canUseGoogle || mode === 'link' || mode === 'google-register') && (
          <div className="auth-options">
            <label className="auth-remember">
              <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} /> Remember me
            </label>
            {(mode === 'login' || mode === 'link') && <button type="button" className="auth-link" onClick={() => changeMode('forgot')} disabled={loading}>Forgot password?</button>}
          </div>
        )}
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? 'Please wait…' : buttonText[mode]}
        </button>
      </form>

      {canUseGoogle && googleClientId && (
        <GoogleButton clientId={googleClientId} onCredential={authenticateWithGoogle} onError={setError} />
      )}
      <div className="auth-footer">
        {mode === 'login' ? (
          <button type="button" className="auth-link" onClick={() => changeMode('register')} disabled={loading}>Create an account</button>
        ) : (
          <button type="button" className="auth-link" onClick={backToLogin} disabled={loading}>Back to sign in</button>
        )}
        {mode === 'reset' && <button type="button" className="auth-link" onClick={() => {
          onResetDone(false);
          changeMode('forgot');
        }} disabled={loading}>Request a new link</button>}
      </div>
    </section>
  );
}
