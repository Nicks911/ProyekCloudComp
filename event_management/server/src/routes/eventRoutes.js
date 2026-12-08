import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  cancelEvent,
  createEvent,
  generateDescription,
  getEvent,
  listManagedEvents,
  listPublishedEvents,
  setEventPoster,
  submitEvent,
  updateEvent,
} from '../controllers/eventController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { uploadPoster } from '../middleware/upload.js';
import { sendAnnouncement } from '../controllers/notificationController.js';

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many AI description requests. Please try again shortly.' },
});

const eventRoutes = Router();
eventRoutes.get('/', listPublishedEvents);
eventRoutes.get('/managed', requireAuth, requireRole('ORGANIZER', 'ADMIN'), listManagedEvents);
eventRoutes.post('/generate-description', requireAuth, requireRole('ORGANIZER', 'ADMIN'), aiLimiter, generateDescription);
eventRoutes.post('/', requireAuth, requireRole('ORGANIZER', 'ADMIN'), createEvent);
eventRoutes.post('/:id/submit', requireAuth, requireRole('ORGANIZER', 'ADMIN'), submitEvent);
eventRoutes.post('/:id/poster', requireAuth, requireRole('ORGANIZER', 'ADMIN'), uploadPoster, setEventPoster);
eventRoutes.patch('/:id', requireAuth, requireRole('ORGANIZER', 'ADMIN'), updateEvent);
eventRoutes.post('/:id/cancel', requireAuth, requireRole('ORGANIZER', 'ADMIN'), cancelEvent);
eventRoutes.post('/:id/announcements', requireAuth, requireRole('ORGANIZER', 'ADMIN'), sendAnnouncement);
eventRoutes.get('/:id', getEvent);

export default eventRoutes;
