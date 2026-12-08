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
import { getSecretManagerStatus } from './config/gcpSecrets.js';
import { checkDbReady, getDbMode } from './db/index.js';
import { isAlreadyExistsError, isNotFoundError } from './db/helpers.js';
import { getPubSubMode } from './services/pubsub.js';
import { ensureLocalUploadDir, getStorageMode, streamPosterFromGcs, uploadDirectory } from './services/storage.js';
import { getAiMode } from './services/vertexAi.js';

const app = express();
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDistDirectory = process.env.STATIC_DIR || path.resolve(currentDirectory, '../../dist');
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.set('trust proxy', 1);

app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  credentials: true,
}));

app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

if (getStorageMode() === 'local') {
  ensureLocalUploadDir();
  app.use('/uploads', express.static(uploadDirectory, {
    setHeaders(response) {
      response.setHeader('X-Content-Type-Options', 'nosniff');
    },
  }));
}

app.get('/api/media/posters/:eventId/:filename', (request, response, next) => {
  const { eventId, filename } = request.params;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(eventId) || !/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(filename)) {
    response.status(400).json({ error: 'Invalid poster path' });
    return;
  }
  streamPosterFromGcs({ eventId, filename }, response, next);
});

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', service: 'campus-events-api' });
});

app.get('/api/ready', async (_request, response) => {
  try {
    await checkDbReady();
    response.json({
      status: 'ready',
      service: 'campus-events-api',
      integrations: {
        database: getDbMode(),
        storage: getStorageMode(),
        ai: getAiMode(),
        pubsub: getPubSubMode(),
        secrets: getSecretManagerStatus().mode,
      },
    });
  } catch (error) {
    console.error('Readiness check failed:', error);
    response.status(503).json({
      status: 'not_ready',
      service: 'campus-events-api',
      error: 'Database connectivity check failed',
    });
  }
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
  const isMulterLimit = error.code?.startsWith('LIMIT_');
  const status = error.status
    || (isNotFoundError(error) ? 404 : isAlreadyExistsError(error) ? 409 : null)
    || (error.code === 'LIMIT_FILE_SIZE' ? 413 : isMulterLimit ? 400 : 500);
  if (status >= 500) {
    console.error(error);
  }
  const message = error.expose || (error.status && error.status < 500) || isMulterLimit
    ? error.message
    : isNotFoundError(error)
      ? 'Requested record not found'
      : isAlreadyExistsError(error)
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
