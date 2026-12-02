import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { apiRequest, downloadFile } from '../api.js';

export function OrganizerEventPage() {
  const { id } = useParams();
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const [event, setEvent] = useState(null);
  const [registrations, setRegistrations] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [token, setToken] = useState('');
  const [announcement, setAnnouncement] = useState({ title: '', message: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [events, currentRegistrations, currentAttendance, currentAnalytics] = await Promise.all([
      apiRequest('/api/events/managed'),
      apiRequest(`/api/events/${id}/registrations`),
      apiRequest(`/api/events/${id}/attendance`),
      apiRequest(`/api/organizer/events/${id}/analytics`),
    ]);
    setEvent(events.find((item) => item.id === id) || null);
    setRegistrations(currentRegistrations);
    setAttendance(currentAttendance);
    setAnalytics(currentAnalytics);
  }, [id]);

  useEffect(() => {
    load().catch((requestError) => setError(requestError.message));
    return () => controlsRef.current?.stop();
  }, [load]);

  async function checkIn(value) {
    setError('');
    setNotice('');
    try {
      const checkedIn = await apiRequest(`/api/events/${id}/check-in`, {
        method: 'POST',
        body: JSON.stringify({ token: value }),
      });
      setNotice(`${checkedIn.student.name} checked in.`);
      setToken('');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function startScanner() {
    setError('');
    try {
      const reader = new BrowserMultiFormatReader();
      controlsRef.current = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result, _scanError, controls) => {
        if (result) {
          controls.stop();
          controlsRef.current = null;
          checkIn(result.getText());
        }
      });
    } catch (requestError) {
      setError(requestError.message || 'Camera access is unavailable. Enter the QR token manually.');
    }
  }

  async function sendAnnouncement(submitEvent) {
    submitEvent.preventDefault();
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`/api/events/${id}/announcements`, {
        method: 'POST',
        body: JSON.stringify(announcement),
      });
      setNotice(`Announcement sent to ${result.recipients} participants.`);
      setAnnouncement({ title: '', message: '' });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function issueCertificates() {
    setError('');
    setNotice('');
    try {
      const issued = await apiRequest(`/api/events/${id}/certificates`, { method: 'POST' });
      setNotice(`${issued.length} certificates are available to attendees.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section className="section page-section">
      <span className="eyebrow">Event operations</span>
      <h1>{event?.title || 'Manage event'}</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {analytics && <div className="stat-grid">
        <div><strong>{analytics.activeRegistrations} / {analytics.capacity}</strong><span>Capacity used</span></div>
        <div><strong>{analytics.activeRegistrations}</strong><span>Active registrations</span></div>
        <div><strong>{analytics.attendances}</strong><span>Check-ins</span></div>
        <div><strong>${analytics.paidRevenue.toFixed(2)}</strong><span>Paid revenue</span></div>
        <div><strong>{analytics.averageRating ? analytics.averageRating.toFixed(1) : '—'}</strong><span>Average rating ({analytics.feedbackCount})</span></div>
      </div>}

      <div className="organizer-layout">
        <section className="dashboard-list">
          <h2>Check in participants</h2>
          <video ref={videoRef} className="scanner-video" muted playsInline />
          <div className="scanner-actions">
            <button type="button" className="button button--secondary" onClick={startScanner}>Start camera scanner</button>
            <button type="button" className="text-button" onClick={() => controlsRef.current?.stop()}>Stop camera</button>
          </div>
          <form className="auth-form" onSubmit={(submitEvent) => { submitEvent.preventDefault(); checkIn(token); }}>
            <label htmlFor="attendance-token">Or paste the QR token</label>
            <textarea id="attendance-token" value={token} onChange={(change) => setToken(change.target.value)} required rows="3" />
            <button className="button button--primary">Record check-in</button>
          </form>

          <h2>Attendance ({attendance.length})</h2>
          <button type="button" className="button button--secondary" onClick={() => downloadFile(`/api/events/${id}/attendance/export`, `attendance-${id}.csv`)}>Export attendance CSV</button>
          <div className="table-scroll"><table><thead><tr><th>Name</th><th>Student ID</th><th>Checked in</th></tr></thead><tbody>
            {attendance.map((item) => <tr key={item.id}><td>{item.student.name}</td><td>{item.student.studentId || '—'}</td><td>{new Date(item.checkedInAt).toLocaleString()}</td></tr>)}
          </tbody></table></div>
        </section>

        <section className="dashboard-list">
          <h2>Participants ({registrations.length})</h2>
          <div className="table-scroll"><table><thead><tr><th>Name</th><th>Payment</th><th>Attendance</th></tr></thead><tbody>
            {registrations.map((item) => <tr key={item.id}><td>{item.student.name}<small>{item.student.email}</small></td><td>{item.paymentStatus}</td><td>{item.attendance ? 'Checked in' : 'Not checked in'}</td></tr>)}
          </tbody></table></div>
          <form className="auth-form" onSubmit={sendAnnouncement}>
            <h2>Send announcement</h2>
            <input value={announcement.title} onChange={(change) => setAnnouncement((current) => ({ ...current, title: change.target.value }))} placeholder="Announcement title" minLength="2" maxLength="120" required />
            <textarea value={announcement.message} onChange={(change) => setAnnouncement((current) => ({ ...current, message: change.target.value }))} placeholder="Message all registered students" minLength="2" maxLength="2000" rows="4" required />
            <button className="button button--secondary">Notify participants</button>
          </form>
          <button type="button" className="button button--secondary" onClick={issueCertificates}>Issue certificates to attendees</button>
        </section>
      </div>
    </section>
  );
}
