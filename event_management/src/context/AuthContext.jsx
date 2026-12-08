import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContext.js';
import { apiRequest, getActiveToken, getWsUrl, setActiveToken } from '../api.js';

const DEVICE_ACCOUNTS_KEY = 'campus_events_device_accounts';

function readDeviceAccounts() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DEVICE_ACCOUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item?.user?.id && item?.token) : [];
  } catch {
    return [];
  }
}

function writeDeviceAccounts(accounts) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(DEVICE_ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [accounts, setAccounts] = useState(readDeviceAccounts);
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  const upsertAccount = useCallback((authData) => {
    const { token, ...profile } = authData;
    if (token) {
      setActiveToken(token);
      setAccounts((current) => {
        const filtered = current.filter((item) => item.user.id !== profile.id);
        const next = [{ user: profile, token }, ...filtered];
        writeDeviceAccounts(next);
        return next;
      });
    }
    setUser(profile);
    return profile;
  }, []);

  useEffect(() => {
    apiRequest('/api/auth/me')
      .then((profile) => {
        setUser(profile);
      })
      .catch(() => {
        setActiveToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const token = getActiveToken();
    if (!user?.id || !token || typeof WebSocket === 'undefined') {
      setWsConnected(false);
      return undefined;
    }

    let closed = false;
    const socket = new WebSocket(getWsUrl(token));
    socket.addEventListener('open', () => {
      if (!closed) setWsConnected(true);
    });
    socket.addEventListener('close', () => {
      if (!closed) setWsConnected(false);
    });
    socket.addEventListener('error', () => {
      if (!closed) setWsConnected(false);
    });
    socket.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(event.data);
        window.dispatchEvent(new CustomEvent('campus-events:ws', { detail: message }));
      } catch {
        // Ignore malformed WebSocket payloads
      }
    });

    return () => {
      closed = true;
      setWsConnected(false);
      socket.close();
    };
  }, [user?.id]);

  const value = useMemo(() => ({
    user,
    accounts,
    wsConnected,
    loading,
    async login(credentials) {
      const authData = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      return upsertAccount(authData);
    },
    async register(credentials) {
      const authData = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      return upsertAccount(authData);
    },
    async switchAccount(userId) {
      const target = accounts.find((item) => item.user.id === userId);
      if (!target) return null;
      setActiveToken(target.token);
      try {
        const freshProfile = await apiRequest('/api/auth/me');
        setUser(freshProfile);
        return freshProfile;
      } catch (error) {
        const remaining = accounts.filter((item) => item.user.id !== userId);
        writeDeviceAccounts(remaining);
        setAccounts(remaining);
        setActiveToken(null);
        setUser(null);
        throw error;
      }
    },
    async logout() {
      const currentId = user?.id;
      await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => null);
      const remaining = accounts.filter((item) => item.user.id !== currentId);
      writeDeviceAccounts(remaining);
      setAccounts(remaining);
      if (remaining.length) {
        setActiveToken(remaining[0].token);
        setUser(remaining[0].user);
      } else {
        setActiveToken(null);
        setUser(null);
      }
    },
  }), [accounts, loading, upsertAccount, user, wsConnected]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
