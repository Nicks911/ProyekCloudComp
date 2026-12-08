import { Router } from 'express';
import {
  adminAnalytics,
  listOrganizerApplications,
  listUsers,
  reviewOrganizer,
  setUserStatus,
  triggerReminderJob,
} from '../controllers/adminController.js';
import { listPendingEvents, reviewEvent } from '../controllers/eventController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const adminRoutes = Router();
adminRoutes.use(requireAuth, requireRole('ADMIN'));
adminRoutes.get('/events/pending', listPendingEvents);
adminRoutes.patch('/events/:id/:decision', reviewEvent);
adminRoutes.get('/users', listUsers);
adminRoutes.patch('/users/:id/status', setUserStatus);
adminRoutes.get('/organizers/pending', listOrganizerApplications);
adminRoutes.patch('/organizers/:id/:decision', reviewOrganizer);
adminRoutes.get('/analytics', adminAnalytics);
adminRoutes.post('/jobs/reminders', triggerReminderJob);

export default adminRoutes;
