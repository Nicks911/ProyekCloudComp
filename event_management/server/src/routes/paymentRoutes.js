import { Router } from 'express';
import { createPaymentCheckout, getPaymentStatus } from '../controllers/paymentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const paymentRoutes = Router();
paymentRoutes.post('/registrations/:id/payment', requireAuth, requireRole('STUDENT'), createPaymentCheckout);
paymentRoutes.get('/payments/:id', requireAuth, getPaymentStatus);

export default paymentRoutes;
