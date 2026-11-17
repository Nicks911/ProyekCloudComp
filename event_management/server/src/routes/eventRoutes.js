import { Router } from 'express';
import { getEvent, listManagedEvents, listPublishedEvents } from '../controllers/eventController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const eventRoutes = Router();
eventRoutes.get('/', listPublishedEvents);
eventRoutes.get('/managed', requireAuth, requireRole('ORGANIZER', 'ADMIN'), listManagedEvents);
eventRoutes.get('/:id', getEvent);

export default eventRoutes;
