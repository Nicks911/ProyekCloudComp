export function EventCard({ event }) {
  return (
    <article className="event-card">
      <div className="event-card__art">{event.categoryInitial}</div>
      <div className="event-card__body">
        <span className="eyebrow">{event.category}</span>
        <h3>{event.title}</h3>
        <p>{event.date} · {event.location}</p>
        <div className="event-card__footer"><span>{event.seats} seats</span><button type="button" className="text-button">View details →</button></div>
      </div>
    </article>
  );
}
