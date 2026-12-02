import { Router } from 'express';
import { eventAnalytics, organizerAnalytics } from '../controllers/adminController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const organizerRoutes = Router();
organizerRoutes.get('/analytics', requireAuth, requireRole('ORGANIZER', 'ADMIN'), organizerAnalytics);
organizerRoutes.get('/events/:id/analytics', requireAuth, requireRole('ORGANIZER', 'ADMIN'), eventAnalytics);

export default organizerRoutes;
