export const apiUrl = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : '');

const TAB_TOKEN_KEY = 'campus_events_tab_token';

export function getActiveToken() {
  if (typeof sessionStorage === 'undefined') return null;
  return sessionStorage.getItem(TAB_TOKEN_KEY);
}

export function setActiveToken(token) {
  if (typeof sessionStorage === 'undefined') return;
  if (token) {
    sessionStorage.setItem(TAB_TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TAB_TOKEN_KEY);
  }
}

export function getWsUrl(token) {
  const base = apiUrl || window.location.origin;
  const wsBase = base.replace(/^http/i, 'ws').replace(/\/+$/, '');
  return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
}

function withAuthHeaders(headers = {}) {
  const token = getActiveToken();
  if (!token) return { ...headers };
  return { ...headers, Authorization: `Bearer ${token}` };
}

export async function apiRequest(path, options = {}) {
  const headers = withAuthHeaders(options.headers);
  if (typeof FormData === 'undefined' || !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
  const body = response.status === 204
    ? null
    : response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : await response.text();
  if (!response.ok) {
    const details = body?.details && typeof body.details === 'object'
      ? Object.entries(body.details)
          .flatMap(([field, messages]) => (Array.isArray(messages) ? messages : [messages]).filter(Boolean).map((msg) => `${field}: ${msg}`))
          .join(' · ')
      : '';
    const baseMessage = body?.error || (typeof body === 'string' ? body : '') || 'Request failed';
    throw new Error(details ? `${baseMessage} (${details})` : baseMessage);
  }
  return body?.data;
}

export async function downloadFile(path, filename) {
  const response = await fetch(`${apiUrl}${path}`, {
    headers: withAuthHeaders(),
    credentials: 'include',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || 'Download failed');
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
