import 'dotenv/config';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import eventRoutes from './routes/eventRoutes.js';
import authRoutes from './routes/authRoutes.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDistDirectory = process.env.STATIC_DIR || path.resolve(currentDirectory, '../../dist');

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', service: 'campus-events-api' });
});

app.use('/api/events', eventRoutes);
app.use('/api/auth', authRoutes);

app.use((error, _request, response, _next) => {
  void _next;
  console.error(error);
  response.status(500).json({ error: 'Internal server error' });
});

app.use(express.static(clientDistDirectory));

app.use((_request, response) => {
  response.sendFile(path.join(clientDistDirectory, 'index.html'), (error) => {
    if (error) {
      response.status(404).json({ error: 'Route not found' });
    }
  });
});

app.listen(port, () => {
  console.log(`CampusEvents API listening on http://localhost:${port}`);
});
