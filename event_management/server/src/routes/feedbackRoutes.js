import { Router } from 'express';
import { listEventFeedback, submitFeedback } from '../controllers/feedbackController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const feedbackRoutes = Router();
feedbackRoutes.post('/events/:id/feedback', requireAuth, requireRole('STUDENT'), submitFeedback);
feedbackRoutes.get('/events/:id/feedback', listEventFeedback);

export default feedbackRoutes;
