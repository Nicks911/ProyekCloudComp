import 'dotenv/config';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import eventRoutes from './routes/eventRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import registrationRoutes from './routes/registrationRoutes.js';
import organizerRoutes from './routes/organizerRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import { stripeWebhook } from './controllers/paymentController.js';
import certificateRoutes from './routes/certificateRoutes.js';
import feedbackRoutes from './routes/feedbackRoutes.js';
import { uploadDirectory } from './middleware/upload.js';

const app = express();
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDistDirectory = process.env.STATIC_DIR || path.resolve(currentDirectory, '../../dist');

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.use(express.json());
app.use(cookieParser());
app.use('/uploads', express.static(uploadDirectory, {
  setHeaders(response) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
  },
}));

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', service: 'campus-events-api' });
});

app.use('/api/events', eventRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', registrationRoutes);
app.use('/api/organizer', organizerRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api', attendanceRoutes);
app.use('/api', paymentRoutes);
app.use('/api', certificateRoutes);
app.use('/api', feedbackRoutes);

app.use((error, _request, response, _next) => {
  void _next;
  console.error(error);
  const isMulterLimit = error.code?.startsWith('LIMIT_');
  const status = error.status
    || (error.code === 'P2025' ? 404 : error.code === 'P2002' ? 409 : null)
    || (error.code === 'LIMIT_FILE_SIZE' ? 413 : isMulterLimit ? 400 : 500);
  const message = (error.status && error.status < 500) || isMulterLimit
    ? error.message
    : error.code === 'P2025'
      ? 'Requested record not found'
      : error.code === 'P2002'
        ? 'A record with the same unique value already exists'
        : 'Internal server error';
  response.status(status).json({
    error: message,
  });
});

app.use(express.static(clientDistDirectory));

app.use((_request, response) => {
  response.sendFile(path.join(clientDistDirectory, 'index.html'), (error) => {
    if (error) {
      response.status(404).json({ error: 'Route not found' });
    }
  });
});

export default app;
