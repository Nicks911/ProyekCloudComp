import { Router } from 'express';
import {
  checkIn,
  createAttendanceToken,
  exportAttendance,
  listAttendance,
} from '../controllers/attendanceController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const attendanceRoutes = Router();
attendanceRoutes.get('/events/:id/attendance-token', requireAuth, requireRole('STUDENT'), createAttendanceToken);
attendanceRoutes.post('/events/:id/check-in', requireAuth, requireRole('ORGANIZER', 'ADMIN'), checkIn);
attendanceRoutes.get('/events/:id/attendance/export', requireAuth, requireRole('ORGANIZER', 'ADMIN'), exportAttendance);
attendanceRoutes.get('/events/:id/attendance', requireAuth, requireRole('ORGANIZER', 'ADMIN'), listAttendance);

export default attendanceRoutes;
