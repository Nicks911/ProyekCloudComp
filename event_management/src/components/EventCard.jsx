import { Link } from 'react-router-dom';

export function EventCard({ event }) {
  const category = event.category?.name || event.category || 'Campus';
  const date = event.startDate
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.startDate))
    : event.date;
  const seats = Number.isInteger(event.capacity)
    ? Math.max(0, event.capacity - (event._count?.registrations || 0))
    : event.seats;

  return (
    <article className="event-card">
      {event.posterUrl
        ? <img className="event-card__poster" src={event.posterUrl} alt="" />
        : <div className="event-card__art" aria-hidden="true">{category.slice(0, 1)}</div>}
      <div className="event-card__body">
        <span className="eyebrow">{category}</span>
        <h3>{event.title}</h3>
        <p>{date} · {event.location}</p>
        <div className="event-card__footer">
          <span>{seats} seats left</span>
          <Link className="text-button" to={`/events/${event.id}`}>View details →</Link>
        </div>
      </div>
    </article>
  );
}
