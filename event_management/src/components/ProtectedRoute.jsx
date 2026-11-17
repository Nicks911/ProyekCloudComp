import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth.js';

export function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <section className="section page-section"><p className="lead">Loading...</p></section>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}
