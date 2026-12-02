import { Router } from 'express';
import { applyAsOrganizer, login, logout, me, register } from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const authRoutes = Router();
authRoutes.post('/register', register);
authRoutes.post('/login', login);
authRoutes.get('/me', requireAuth, me);
authRoutes.post('/logout', logout);
authRoutes.post('/organizer-application', requireAuth, requireRole('STUDENT'), applyAsOrganizer);

export default authRoutes;
