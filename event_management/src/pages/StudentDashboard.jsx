import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest, downloadFile } from '../api.js';

function isEventOver(event) {
  return new Date(event.endDate) < new Date();
}

export function StudentDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [registrations, setRegistrations] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [qrCodes, setQrCodes] = useState({});
  const [ratings, setRatings] = useState({});
  const [comments, setComments] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [myRegistrations, myCertificates] = await Promise.all([
      apiRequest('/api/users/me/registrations'),
      apiRequest('/api/users/me/certificates'),
    ]);
    setRegistrations(myRegistrations);
    setCertificates(myCertificates);
  }, []);

  useEffect(() => {
    load().catch((requestError) => setError(requestError.message));
  }, [load]);

  useEffect(() => {
    const paymentState = searchParams.get('payment');
    const regId = searchParams.get('regId');
    if (paymentState === 'success' && regId) {
      apiRequest(`/api/payments/${encodeURIComponent(regId)}`)
        .then((payment) => {
          if (payment?.status === 'PAID') {
            setNotice('Midtrans payment confirmed.');
          } else {
            setNotice(`Payment status: ${payment?.status || 'PENDING'}.`);
          }
          return load();
        })
        .catch((requestError) => setError(requestError.message))
        .finally(() => {
          setSearchParams({}, { replace: true });
        });
    }
  }, [load, searchParams, setSearchParams]);

  useEffect(() => {
    function handleWsMessage(event) {
      if (event.detail?.type === 'payment.confirmed' || event.detail?.type === 'notification') {
        load().catch(() => null);
      }
    }
    window.addEventListener('campus-events:ws', handleWsMessage);
    return () => window.removeEventListener('campus-events:ws', handleWsMessage);
  }, [load]);

  async function cancelRegistration(eventId) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/events/${eventId}/register`, { method: 'DELETE' });
      setNotice('Registration cancelled.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function pay(registrationId) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/registrations/${registrationId}/payment`, { method: 'POST' });
      setNotice('Payment confirmed.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function showQr(eventId) {
    setError('');
    try {
      const qr = await apiRequest(`/api/events/${eventId}/attendance-token`);
      setQrCodes((current) => ({ ...current, [eventId]: qr }));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function submitFeedback(eventId) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/events/${eventId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating: ratings[eventId] || 5, comment: comments[eventId] || '' }),
      });
      setNotice('Thanks for sharing your feedback.');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section className="section page-section">
      <span className="eyebrow">Student dashboard</span>
      <h1>Your campus events.</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      <div className="dashboard-list">
        <h2>My registrations</h2>
        {!registrations.length && <p className="lead">You have no registrations yet. <Link className="text-button" to="/events">Explore events</Link></p>}
        {registrations.map((registration) => {
          const event = registration.event;
          const active = registration.registrationStatus === 'ACTIVE';
          const attended = Boolean(registration.attendance);
          const certificate = certificates.find((item) => item.eventId === event.id);
          return (
            <article className="dashboard-card" key={registration.id}>
              <div className="dashboard-card__heading">
                <div><h3><Link to={`/events/${event.id}`}>{event.title}</Link></h3><p>{new Date(event.startDate).toLocaleString()} · {event.location}</p></div>
                <span className={`status-badge status-badge--${registration.paymentStatus.toLowerCase()}`}>{registration.registrationStatus} · {registration.paymentStatus}</span>
              </div>
              <div className="dashboard-card__actions">
                {active && registration.paymentStatus === 'PENDING' && <button className="button button--primary" onClick={() => pay(registration.id)}>Pay IDR {Math.round(Number(event.price)).toLocaleString('id-ID')}</button>}
                {active && registration.paymentStatus !== 'PENDING' && <button className="button button--secondary" onClick={() => cancelRegistration(event.id)}>Cancel registration</button>}
                {active && !attended && <button className="button button--secondary" onClick={() => showQr(event.id)}>Show check-in QR</button>}
                {certificate && <button className="button button--secondary" onClick={() => downloadFile(`/api/certificates/${certificate.id}/download`, `${certificate.certificateNumber}.svg`)}>Download certificate</button>}
              </div>
              {qrCodes[event.id] && (
                <div className="qr-card">
                  <img src={qrCodes[event.id].qrCode} alt="Attendance QR code" />
                  <p>This QR code expires at {new Date(qrCodes[event.id].expiresAt).toLocaleTimeString()}.</p>
                </div>
              )}
              {active && attended && isEventOver(event) && !registration.feedback && (
                <form className="feedback-form" onSubmit={(submitEvent) => { submitEvent.preventDefault(); submitFeedback(event.id); }}>
                  <h4>Share feedback</h4>
                  <label>Rating
                    <select value={ratings[event.id] || 5} onChange={(change) => setRatings((current) => ({ ...current, [event.id]: Number(change.target.value) }))}>
                      {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
                    </select>
                  </label>
                  <textarea rows="3" maxLength="2000" value={comments[event.id] || ''} onChange={(change) => setComments((current) => ({ ...current, [event.id]: change.target.value }))} placeholder="What did you think?" />
                  <button className="button button--secondary" type="submit">Submit feedback</button>
                </form>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
