import { useState } from 'react';
import { apiRequest } from '../api.js';

export function OrganizerApplicationPage() {
  const [organizationName, setOrganizationName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/organizer-application', {
        method: 'POST',
        body: JSON.stringify({ organizationName, description }),
      });
      setNotice('Your application has been sent to an administrator for review.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="section page-section auth-page">
      <span className="eyebrow">Organizer access</span>
      <h1>Apply to organize.</h1>
      <p className="lead">Approved organizers can create events and submit them for campus review.</p>
      <form className="auth-form" onSubmit={submit}>
        <input value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Club or organization name" minLength="2" maxLength="120" required />
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Tell us about your organization" rows="4" maxLength="1000" />
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        <button className="button button--primary" disabled={submitting}>{submitting ? 'Submitting...' : 'Submit application'}</button>
      </form>
    </section>
  );
}
