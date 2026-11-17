import { useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContext.js';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:4000';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    credentials: 'include',
  });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    throw new Error(body?.error || 'Request failed');
  }
  return body?.data;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    request('/api/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    async login(credentials) {
      const authenticatedUser = await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setUser(authenticatedUser);
    },
    async register(credentials) {
      const authenticatedUser = await request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setUser(authenticatedUser);
    },
    async logout() {
      await request('/api/auth/logout', { method: 'POST' });
      setUser(null);
    },
  }), [loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
