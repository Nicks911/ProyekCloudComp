import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth.js';

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [isRegistering, setIsRegistering] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', studentId: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const authenticatedUser = isRegistering
        ? await register(form)
        : await login({ email: form.email, password: form.password });
      navigate(authenticatedUser.role === 'ADMIN' ? '/admin' : authenticatedUser.role === 'ORGANIZER' ? '/organize' : '/dashboard');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="section page-section auth-page">
      <span className="eyebrow">{isRegistering ? 'Join campus events' : 'Welcome back'}</span>
      <h1>{isRegistering ? 'Create your account' : 'Sign in'}</h1>
      <form className="auth-form" onSubmit={submit}>
        {isRegistering && <input name="name" value={form.name} onChange={updateField} placeholder="Full name" autoComplete="name" required />}
        {isRegistering && <input name="studentId" value={form.studentId} onChange={updateField} placeholder="Student ID (optional)" />}
        <input name="email" type="email" value={form.email} onChange={updateField} placeholder="Email address" autoComplete="email" required />
        <input name="password" type="password" value={form.password} onChange={updateField} placeholder="Password (8+ characters)" autoComplete={isRegistering ? 'new-password' : 'current-password'} minLength="8" required />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button--primary" type="submit" disabled={submitting}>{submitting ? 'Please wait...' : isRegistering ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="auth-switch">
        {isRegistering ? 'Already have an account?' : 'New to CampusEvents?'}{' '}
        <button className="text-button" type="button" onClick={() => { setIsRegistering(!isRegistering); setError(''); }}>
          {isRegistering ? 'Sign in' : 'Create an account'}
        </button>
      </p>
      <Link to="/events" className="text-button">Continue browsing events</Link>
    </section>
  );
}
