import { useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContext.js';
import { apiRequest } from '../api.js';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    async login(credentials) {
      const authenticatedUser = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setUser(authenticatedUser);
      return authenticatedUser;
    },
    async register(credentials) {
      const authenticatedUser = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setUser(authenticatedUser);
      return authenticatedUser;
    },
    async logout() {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      setUser(null);
    },
  }), [loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
