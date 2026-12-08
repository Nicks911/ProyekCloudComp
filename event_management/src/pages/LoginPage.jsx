import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth.js';

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [isRegistering, setIsRegistering] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '', studentId: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const studentIdPattern = /^\d{2}(?:\d{2})?[A-Za-z0-9]{1,6}\d{2,6}$/;

  function updateField(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (isRegistering && !studentIdPattern.test(form.studentId.trim())) {
      setError('Student ID must follow the format: Entry Year + Major Code + Student Number (e.g. 2024TI001).');
      return;
    }
    if (isRegistering && form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const authenticatedUser = isRegistering
        ? await register({
            name: form.name,
            email: form.email,
            password: form.password,
            studentId: form.studentId.trim(),
          })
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
        {isRegistering && (
          <input
            name="studentId"
            value={form.studentId}
            onChange={updateField}
            placeholder="Student ID (Year + Major Code + No., e.g. 2024TI001)"
            title="Format: Entry Year + Major Code + Student Number (e.g. 2024TI001 or 202401001)"
            required
          />
        )}
        <input name="email" type="email" value={form.email} onChange={updateField} placeholder="Email address" autoComplete="email" required />
        <input
          name="password"
          type={showPassword ? 'text' : 'password'}
          value={form.password}
          onChange={updateField}
          placeholder="Password (8+ characters)"
          autoComplete={isRegistering ? 'new-password' : 'current-password'}
          minLength="8"
          required
        />
        {isRegistering && (
          <input
            name="confirmPassword"
            type={showPassword ? 'text' : 'password'}
            value={form.confirmPassword}
            onChange={updateField}
            placeholder="Confirm password"
            autoComplete="new-password"
            minLength="8"
            required
          />
        )}
        <label className="auth-checkbox">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
          />
          Show password
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button--primary" type="submit" disabled={submitting}>{submitting ? 'Please wait...' : isRegistering ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="auth-switch">
        {isRegistering ? 'Already have an account?' : 'New to CampusEvents?'}{' '}
        <button
          className="text-button"
          type="button"
          onClick={() => {
            setIsRegistering(!isRegistering);
            setForm((current) => ({ ...current, confirmPassword: '' }));
            setError('');
          }}
        >
          {isRegistering ? 'Sign in' : 'Create an account'}
        </button>
      </p>
      <Link to="/events" className="text-button">Continue browsing events</Link>
    </section>
  );
}
