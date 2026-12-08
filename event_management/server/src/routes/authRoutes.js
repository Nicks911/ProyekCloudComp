import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { applyAsOrganizer, login, logout, me, register } from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const authRoutes = Router();
authRoutes.post('/register', authLimiter, register);
authRoutes.post('/login', authLimiter, login);
authRoutes.get('/me', requireAuth, me);
authRoutes.post('/logout', logout);
authRoutes.post('/organizer-application', requireAuth, requireRole('STUDENT'), applyAsOrganizer);

export default authRoutes;
