import { Router } from 'express';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notificationController.js';
import { requireAuth } from '../middleware/auth.js';

const notificationRoutes = Router();
notificationRoutes.use(requireAuth);
notificationRoutes.get('/', listNotifications);
notificationRoutes.post('/read-all', markAllNotificationsRead);
notificationRoutes.patch('/:id/read', markNotificationRead);

export default notificationRoutes;
