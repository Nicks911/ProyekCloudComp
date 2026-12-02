import { useEffect, useMemo, useState } from 'react';
import { EventCard } from '../components/EventCard.jsx';
import { apiRequest } from '../api.js';

export function EventsPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [category, setCategory] = useState('all');
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/events')
      .then(setEvents)
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  const categories = [...new Set(events.map((event) => event.category?.name).filter(Boolean))].sort();
  const query = searchTerm.trim().toLowerCase();
  const filteredEvents = useMemo(() => events.filter((event) => {
    const matchesText = !query || `${event.title} ${event.location}`.toLowerCase().includes(query);
    const matchesCategory = category === 'all' || event.category?.name === category;
    return matchesText && matchesCategory;
  }), [events, query, category]);

  return (
    <section className="section page-section">
      <span className="eyebrow">Discover</span>
      <h1>Find your next event</h1>
      <div className="filters">
        <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search events..." aria-label="Search events" />
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option>
          {categories.map((item) => <option key={item}>{item}</option>)}
        </select>
      </div>
      <div className="event-grid">{filteredEvents.map((event) => <EventCard key={event.id} event={event} />)}</div>
      {loading && <p className="lead">Loading events...</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && !error && !filteredEvents.length && <p className="lead">No events match your search.</p>}
    </section>
  );
}
