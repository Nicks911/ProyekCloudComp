import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(() => apiRequest('/api/notifications').then(setNotifications), []);
  useEffect(() => {
    load().catch((requestError) => setError(requestError.message));
  }, [load]);

  async function markRead(id) {
    setError('');
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function markAllRead() {
    setError('');
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section className="section page-section">
      <div className="section__heading"><div><span className="eyebrow">Updates</span><h1>Notifications</h1></div><button className="text-button" onClick={markAllRead}>Mark all read</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dashboard-list">
        {notifications.map((notification) => (
          <article className={`notification-card${notification.isRead ? '' : ' notification-card--unread'}`} key={notification.id}>
            <div><strong>{notification.title}</strong><p>{notification.message}</p><time>{new Date(notification.createdAt).toLocaleString()}</time></div>
            {!notification.isRead && <button className="text-button" onClick={() => markRead(notification.id)}>Mark read</button>}
          </article>
        ))}
        {!notifications.length && <p className="lead">You are all caught up.</p>}
      </div>
    </section>
  );
}
