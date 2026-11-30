import { useState } from 'react';
import { LogOut, UserRound } from 'lucide-react';
import { api } from '../api';
import './ProfileView.css';

const detailsFrom = user => ({
  name: user.name || '',
  phone: user.phone || '',
  institution: user.institution || '',
  program: user.program || '',
  bio: user.bio || ''
});

export default function ProfileView({ user, onProfileSaved, onLogout }) {
  const [details, setDetails] = useState(() => detailsFrom(user));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  const saved = detailsFrom(user);
  const hasChanges = Object.keys(details).some(field => details[field].trim() !== saved[field]);

  function change(field, value) {
    setDetails(current => ({ ...current, [field]: value }));
    setNotice('');
    setError('');
  }

  async function save(event) {
    event.preventDefault();
    if (!hasChanges || saving) return;
    setNotice('');
    if (!details.name.trim()) {
      setError('Enter your full name.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const { user: updatedUser } = await api.updateProfile(details);
      onProfileSaved(updatedUser);
      setDetails(detailsFrom(updatedUser));
      setNotice('Profile saved.');
    } catch (err) {
      setError(err.message || 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="profile-settings">
      <header className="glass-panel glass-glow profile-overview">
        <div className="profile-avatar" aria-hidden="true">{initials || <UserRound size={32} />}</div>
        <div>
          <h2>{user.name}</h2>
          <p>{user.email}</p>
        </div>
      </header>

      <section className="glass-panel profile-details" aria-labelledby="profile-details-heading">
        <h3 id="profile-details-heading">Personal details</h3>
        <form className="profile-form" onSubmit={save}>
          <fieldset disabled={saving}>
            <label>Full name
              <input type="text" className="input-field" autoComplete="name" maxLength={100} required
                value={details.name} onChange={event => change('name', event.target.value)} />
            </label>
            <label>Account email
              <input type="email" className="input-field" value={user.email} readOnly />
            </label>
            <label>Phone number (optional)
              <input type="tel" className="input-field" autoComplete="tel" maxLength={32}
                value={details.phone} onChange={event => change('phone', event.target.value)} />
            </label>
            <label>School or college
              <input type="text" className="input-field" autoComplete="organization" maxLength={120}
                value={details.institution} onChange={event => change('institution', event.target.value)} />
            </label>
            <label>Course or program
              <input type="text" className="input-field" maxLength={120}
                value={details.program} onChange={event => change('program', event.target.value)} />
            </label>
            <label className="profile-bio">
              About me
              <textarea className="input-field" rows={4} maxLength={500}
                value={details.bio} onChange={event => change('bio', event.target.value)} />
            </label>
          </fieldset>

          <div className="profile-actions">
            <button type="submit" className="btn btn-primary" disabled={!hasChanges || saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {hasChanges && <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => {
              setDetails(saved);
              setError('');
            }}>Discard changes</button>}
          </div>
          {notice && <p role="status" className="profile-notice">{notice}</p>}
          {error && <p role="alert" className="profile-error">{error}</p>}
        </form>
      </section>

      <div className="profile-actions">
        <button type="button" className="btn btn-danger" onClick={onLogout}>
          <LogOut size={17} aria-hidden="true" /> Sign out
        </button>
      </div>
    </div>
  );
}
