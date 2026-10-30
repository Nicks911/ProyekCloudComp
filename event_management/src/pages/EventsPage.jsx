import { useMemo, useState } from 'react';
import { EventCard } from '../components/EventCard.jsx';

export function EventsPage({ events }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [category, setCategory] = useState('all');
  const filteredEvents = useMemo(() => events.filter((event) => event.matches(searchTerm, category)), [events, searchTerm, category]);

  return (
    <section className="section page-section">
      <span className="eyebrow">Discover</span>
      <h1>Find your next event</h1>
      <div className="filters">
        <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search events..." aria-label="Search events" />
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option><option>Technology</option><option>Sports</option><option>Career</option>
        </select>
      </div>
      <div className="event-grid">{filteredEvents.map((event) => <EventCard key={event.id} event={event} />)}</div>
      {!filteredEvents.length && <p className="lead">No events match your search.</p>}
    </section>
  );
}
