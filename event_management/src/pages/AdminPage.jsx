import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export function AdminPage() {
  const [events, setEvents] = useState([]);
  const [organizers, setOrganizers] = useState([]);
  const [users, setUsers] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [triggeringJob, setTriggeringJob] = useState(false);

  const load = useCallback(async () => {
    const [pendingEvents, pendingOrganizers, allUsers, stats] = await Promise.all([
      apiRequest('/api/admin/events/pending'),
      apiRequest('/api/admin/organizers/pending'),
      apiRequest('/api/admin/users'),
      apiRequest('/api/admin/analytics'),
    ]);
    setEvents(pendingEvents);
    setOrganizers(pendingOrganizers);
    setUsers(allUsers);
    setAnalytics(stats);
  }, []);

  useEffect(() => {
    load().catch((requestError) => setError(requestError.message));
  }, [load]);

  async function reviewEvent(id, decision) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/events/${id}/${decision}`, {
        method: 'PATCH',
        body: JSON.stringify({ note: decision === 'reject' ? 'Please revise and resubmit this event.' : '' }),
      });
      setNotice(`Event ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function reviewOrganizer(id, decision) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/organizers/${id}/${decision}`, { method: 'PATCH' });
      setNotice(`Organizer application ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggleUser(user) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      setNotice(`Account ${user.isActive ? 'suspended' : 'activated'}.`);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function triggerReminders() {
    setError('');
    setNotice('');
    setTriggeringJob(true);
    try {
      const result = await apiRequest('/api/admin/jobs/reminders', { method: 'POST' });
      setNotice(`Pub/Sub reminder job queued (message ${result.messageId}).`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setTriggeringJob(false);
    }
  }

  return (
    <section className="section page-section">
      <div className="section__heading">
        <div>
          <span className="eyebrow">Campus administration</span>
          <h1>Platform dashboard.</h1>
        </div>
        <button className="button button--secondary" type="button" onClick={triggerReminders} disabled={triggeringJob}>
          {triggeringJob ? 'Queuing job...' : 'Run reminder job (Pub/Sub)'}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {analytics && <div className="stat-grid">
        <div><strong>{analytics.users}</strong><span>Users</span></div>
        <div><strong>{analytics.events}</strong><span>Events</span></div>
        <div><strong>{analytics.activeRegistrations}</strong><span>Registrations</span></div>
        <div><strong>{analytics.attendances}</strong><span>Check-ins</span></div>
        <div><strong>${analytics.paidRevenue.toFixed(2)}</strong><span>Paid revenue</span></div>
      </div>}

      <div className="admin-grid">
        <section className="dashboard-list">
          <h2>Events awaiting approval ({events.length})</h2>
          {events.map((event) => (
            <article className="dashboard-card" key={event.id}>
              <span className="eyebrow">{event.category.name} · {event.organizer.name}</span>
              <h3>{event.title}</h3>
              <p>{event.location} · {new Date(event.startDate).toLocaleString()}</p>
              <p>{event.description}</p>
              <div className="dashboard-card__actions">
                <button className="button button--primary" onClick={() => reviewEvent(event.id, 'approve')}>Approve</button>
                <button className="button button--secondary" onClick={() => reviewEvent(event.id, 'reject')}>Reject</button>
              </div>
            </article>
          ))}
          {!events.length && <p className="lead">No events need review.</p>}
        </section>
        <section className="dashboard-list">
          <h2>Organizer applications ({organizers.length})</h2>
          {organizers.map((profile) => (
            <article className="dashboard-card" key={profile.id}>
              <h3>{profile.organizationName}</h3>
              <p>{profile.user.name} · {profile.user.email}</p>
              <p>{profile.description}</p>
              <div className="dashboard-card__actions">
                <button className="button button--primary" onClick={() => reviewOrganizer(profile.userId, 'approve')}>Approve</button>
                <button className="button button--secondary" onClick={() => reviewOrganizer(profile.userId, 'reject')}>Reject</button>
              </div>
            </article>
          ))}
          {!organizers.length && <p className="lead">No organizer applications need review.</p>}
        </section>
      </div>

      <section className="dashboard-list admin-users">
        <h2>Users ({users.length})</h2>
        <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>{user.name}</td><td>{user.email}</td><td>{user.role}</td>
              <td>{user.isActive ? 'Active' : 'Suspended'}</td>
              <td><button className="text-button" onClick={() => toggleUser(user)}>{user.isActive ? 'Suspend' : 'Activate'}</button></td>
            </tr>
          ))}
        </tbody></table></div>
      </section>
    </section>
  );
}
