import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { Event } from './models/Event.js';
import { EventCard } from './components/EventCard.jsx';
import { EventsPage } from './pages/EventsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { useAuth } from './context/useAuth.js';

const featuredEvents = [
  new Event({ title: 'Innovation & Technology Fair', category: 'Technology', date: 'Nov 14, 2026', location: 'Main Hall', seats: 120 }),
  new Event({ title: 'Interfaculty Sports Day', category: 'Sports', date: 'Nov 21, 2026', location: 'Campus Stadium', seats: 250 }),
  new Event({ title: 'Career Preparation Workshop', category: 'Career', date: 'Dec 02, 2026', location: 'Auditorium B', seats: 80 }),
];

function HomePage() {
  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">Your campus, in one place</span>
          <h1>Make every campus moment count.</h1>
          <p>Find events, meet your community, and turn participation into opportunities.</p>
          <div className="hero__actions">
            <Link className="button button--primary" to="/events">Explore events</Link>
            <Link className="button button--secondary" to="/organize">Organize an event</Link>
          </div>
        </div>
        <div className="hero__orb" aria-hidden="true"><span>CE</span></div>
      </section>
      <section className="section">
        <div className="section__heading">
          <div><span className="eyebrow">Happening soon</span><h2>Featured events</h2></div>
          <Link className="text-button" to="/events">View all events →</Link>
        </div>
        <div className="event-grid">{featuredEvents.map((event) => <EventCard key={event.id} event={event} />)}</div>
      </section>
    </>
  );
}

function App() {
  const { user, logout } = useAuth();

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/">Campus<span>Events</span></Link>
        <nav><Link to="/events">Explore</Link><Link to="/organize">Organize</Link>{user ? <><span>{user.name}</span><button className="button button--small" onClick={logout}>Sign out</button></> : <Link to="/login" className="button button--small">Sign in</Link>}</nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/events" element={<EventsPage events={featuredEvents} />} />
          <Route path="/organize" element={<ProtectedRoute roles={['ORGANIZER', 'ADMIN']}><section className="section page-section"><span className="eyebrow">For organizers</span><h1>Bring your event to campus.</h1><p className="lead">Organizer tools for creating events, managing registrations, checking attendance, and measuring impact are coming in the next milestone.</p><Link className="button button--primary" to="/events">Browse existing events</Link></section></ProtectedRoute>} />
          <Route path="/login" element={user ? <Navigate to="/events" replace /> : <LoginPage />} />
        </Routes>
      </main>
      <footer><span className="brand">Campus<span>Events</span></span><span>College event management, made simple.</span></footer>
    </div>
  );
}

export default App;
