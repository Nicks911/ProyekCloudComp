import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { EventCard } from './components/EventCard.jsx';
import { AdminPage } from './pages/AdminPage.jsx';
import { EventDetailsPage } from './pages/EventDetailsPage.jsx';
import { CertificateVerificationPage } from './pages/CertificateVerificationPage.jsx';
import { EventsPage } from './pages/EventsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';
import { OrganizerApplicationPage } from './pages/OrganizerApplicationPage.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { StudentDashboard } from './pages/StudentDashboard.jsx';
import { useAuth } from './context/useAuth.js';
import { OrganizerPage } from './pages/OrganizerPage.jsx';
import { apiRequest } from './api.js';

const OrganizerEventPage = lazy(() => import('./pages/OrganizerEventPage.jsx').then(({ OrganizerEventPage: Page }) => ({ default: Page })));

function HomePage() {
  const { user } = useAuth();
  const [featuredEvents, setFeaturedEvents] = useState([]);
  const [error, setError] = useState('');
  const organizePath = user?.role === 'STUDENT'
    ? '/organize/apply'
    : user?.role === 'ORGANIZER' || user?.role === 'ADMIN'
      ? '/organize'
      : '/login';
  useEffect(() => {
    apiRequest('/api/events')
      .then((events) => setFeaturedEvents(events.slice(0, 3)))
      .catch((requestError) => setError(requestError.message));
  }, []);

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">Your campus, in one place</span>
          <h1>Make every campus moment count.</h1>
          <p>Find events, meet your community, and turn participation into opportunities.</p>
          <div className="hero__actions">
            <Link className="button button--primary" to="/events">Explore events</Link>
            <Link className="button button--secondary" to={organizePath}>Organize an event</Link>
          </div>
        </div>
        <div className="hero__orb" aria-hidden="true"><span>CE</span></div>
      </section>
      <section className="section">
        <div className="section__heading">
          <div><span className="eyebrow">Happening soon</span><h2>Featured events</h2></div>
          <Link className="text-button" to="/events">View all events →</Link>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!featuredEvents.length && !error && <p className="lead">No upcoming events yet. Check back soon.</p>}
        <div className="event-grid">{featuredEvents.map((event) => <EventCard key={event.id} event={event} />)}</div>
      </section>
    </>
  );
}

function LoginRoute({ user }) {
  const [searchParams] = useSearchParams();
  const addingAccount = searchParams.get('addAccount') === '1';
  if (user && !addingAccount) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : user.role === 'ORGANIZER' ? '/organize' : '/dashboard'} replace />;
  }
  return <LoginPage />;
}

function App() {
  const { user, accounts, wsConnected, switchAccount, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState('');

  async function handleLogout() {
    setLogoutError('');
    try {
      await logout();
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  async function handleSwitchAccount(event) {
    const targetId = event.target.value;
    if (!targetId || targetId === user?.id) return;
    setLogoutError('');
    try {
      const nextUser = await switchAccount(targetId);
      if (nextUser) {
        navigate(nextUser.role === 'ADMIN' ? '/admin' : nextUser.role === 'ORGANIZER' ? '/organize' : '/dashboard');
      }
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/">Campus<span>Events</span></Link>
        <nav>
          <Link to="/events">Explore</Link>
          {user?.role === 'STUDENT' && <><Link to="/dashboard">My events</Link><Link to="/organize/apply">Organize</Link></>}
          {user?.role === 'ORGANIZER' && <Link to="/organize">Manage events</Link>}
          {user?.role === 'ADMIN' && <Link to="/admin">Admin</Link>}
          {user && <Link to="/notifications">Notifications</Link>}
          {user ? (
            <div className="account-switcher">
              <span className={`ws-indicator ${wsConnected ? 'ws-indicator--online' : ''}`} title={wsConnected ? 'WebSocket connected' : 'WebSocket offline'} />
              {accounts.length > 1 ? (
                <select className="account-select" aria-label="Switch account" value={user.id} onChange={handleSwitchAccount}>
                  {accounts.map((item) => (
                    <option key={item.user.id} value={item.user.id}>
                      {item.user.name} ({item.user.role})
                    </option>
                  ))}
                </select>
              ) : (
                <span>{user.name}</span>
              )}
              <Link to="/login?addAccount=1" className="text-button">+ Account</Link>
              <button className="button button--small" onClick={handleLogout}>Sign out</button>
            </div>
          ) : <Link to="/login" className="button button--small">Sign in</Link>}
        </nav>
      </header>
      {logoutError && <p className="form-error section" role="alert">{logoutError}</p>}
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:id" element={<EventDetailsPage />} />
          <Route path="/certificates/verify/:code" element={<CertificateVerificationPage />} />
          <Route path="/organize" element={<ProtectedRoute roles={['ORGANIZER', 'ADMIN']}><OrganizerPage /></ProtectedRoute>} />
          <Route path="/organize/events/:id" element={<Suspense fallback={<section className="section page-section"><p className="lead">Loading event tools...</p></section>}><ProtectedRoute roles={['ORGANIZER', 'ADMIN']}><OrganizerEventPage /></ProtectedRoute></Suspense>} />
          <Route path="/organize/apply" element={<ProtectedRoute roles={['STUDENT']}><OrganizerApplicationPage /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute roles={['STUDENT']}><StudentDashboard /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute roles={['ADMIN']}><AdminPage /></ProtectedRoute>} />
          <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
          <Route path="/login" element={<LoginRoute user={user} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer><span className="brand">Campus<span>Events</span></span><span>College event management, made simple.</span></footer>
    </div>
  );
}

export default App;
