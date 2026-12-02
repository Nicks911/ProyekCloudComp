import { Router } from 'express';
import {
  cancelRegistration,
  listEventRegistrations,
  listMyRegistrations,
  registerForEvent,
} from '../controllers/registrationController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const registrationRoutes = Router();
registrationRoutes.get('/users/me/registrations', requireAuth, requireRole('STUDENT'), listMyRegistrations);
registrationRoutes.post('/events/:id/register', requireAuth, requireRole('STUDENT'), registerForEvent);
registrationRoutes.delete('/events/:id/register', requireAuth, requireRole('STUDENT'), cancelRegistration);
registrationRoutes.get('/events/:id/registrations', requireAuth, requireRole('ORGANIZER', 'ADMIN'), listEventRegistrations);

export default registrationRoutes;
