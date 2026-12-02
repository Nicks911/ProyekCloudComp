import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../api.js';
import { useAuth } from '../context/useAuth.js';

export function EventDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [event, setEvent] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [feedbackError, setFeedbackError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);

  useEffect(() => {
    apiRequest(`/api/events/${id}`)
      .then(setEvent)
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
    apiRequest(`/api/events/${id}/feedback`)
      .then(setFeedback)
      .catch((requestError) => setFeedbackError(requestError.message));
  }, [id]);

  async function register() {
    if (!user) {
      navigate('/login');
      return;
    }
    setRegistering(true);
    setError('');
    try {
      await apiRequest(`/api/events/${id}/register`, { method: 'POST' });
      navigate('/dashboard');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRegistering(false);
    }
  }

  if (loading) return <section className="section page-section"><p className="lead">Loading event...</p></section>;
  if (!event) return <section className="section page-section"><p className="form-error" role="alert">{error || 'Event not found.'}</p><Link to="/events">Browse events</Link></section>;

  const seatsLeft = Math.max(0, event.capacity - (event._count?.registrations || 0));
  const deadlinePassed = new Date(event.registrationDeadline) < new Date();
  const category = event.category?.name || 'Campus';

  return (
    <section className="section page-section event-detail">
      <Link to="/events" className="text-button">← All events</Link>
      {event.posterUrl && <img className="event-detail__poster" src={event.posterUrl} alt="" />}
      <span className="eyebrow">{category}</span>
      <h1>{event.title}</h1>
      <p className="lead">{event.description}</p>
      <dl className="event-facts">
        <div><dt>When</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(event.startDate))}</dd></div>
        <div><dt>Location</dt><dd>{event.location}</dd></div>
        <div><dt>Organizer</dt><dd>{event.organizer?.name}</dd></div>
        <div><dt>Available seats</dt><dd>{seatsLeft}</dd></div>
        <div><dt>Registration deadline</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.registrationDeadline))}</dd></div>
        <div><dt>Price</dt><dd>{Number(event.price) === 0 ? 'Free' : `$${Number(event.price).toFixed(2)}`}</dd></div>
        {feedback?.count > 0 && <div><dt>Attendee rating</dt><dd>{feedback.averageRating.toFixed(1)} / 5 ({feedback.count})</dd></div>}
      </dl>
      {error && <p className="form-error" role="alert">{error}</p>}
      {feedbackError && <p className="form-error" role="status">{feedbackError}</p>}
      {user?.role === 'STUDENT' && (
        <button className="button button--primary" type="button" onClick={register} disabled={registering || seatsLeft === 0 || deadlinePassed}>
          {registering ? 'Registering...' : seatsLeft === 0 ? 'Event full' : deadlinePassed ? 'Registration closed' : 'Register'}
        </button>
      )}
      {!user && <Link className="button button--primary" to="/login">Sign in to register</Link>}
      {user && user.role !== 'STUDENT' && <p className="lead">Student accounts can register for this event.</p>}
    </section>
  );
}
