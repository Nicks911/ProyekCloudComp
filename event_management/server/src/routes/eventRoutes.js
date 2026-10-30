import { Router } from 'express';
import { getEvent, listPublishedEvents } from '../controllers/eventController.js';

const eventRoutes = Router();
eventRoutes.get('/', listPublishedEvents);
eventRoutes.get('/:id', getEvent);

export default eventRoutes;
