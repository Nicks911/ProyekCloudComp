import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { prisma } from '../db.js';
import { getJwtSecret } from '../middleware/auth.js';
import { notifyUsers } from '../services/notifications.js';
import { httpError } from '../utils/httpError.js';

function canManageEvent(user, organizerId) {
  return user.role === 'ADMIN' || user.id === organizerId;
}

export async function createAttendanceToken(request, response, next) {
  try {
    const registration = await prisma.registration.findUnique({
      where: {
        eventId_studentId: { eventId: request.params.id, studentId: request.user.id },
      },
      include: { event: true },
    });
    if (!registration || registration.registrationStatus !== 'ACTIVE') {
      response.status(403).json({ error: 'An active registration is required to check in' });
      return;
    }
    if (!['NOT_REQUIRED', 'PAID'].includes(registration.paymentStatus)) {
      response.status(403).json({ error: 'Payment must be completed before check-in' });
      return;
    }

    const now = Date.now();
    if (now < registration.event.startDate.getTime() || now > registration.event.endDate.getTime()) {
      response.status(409).json({ error: 'Attendance check-in is only available during the event' });
      return;
    }

    const token = jwt.sign({
      sub: request.user.id,
      eventId: registration.eventId,
      registrationId: registration.id,
      type: 'ATTENDANCE',
      jti: randomUUID(),
    }, getJwtSecret(), { expiresIn: '5m' });
    response.json({
      data: {
        token,
        qrCode: await QRCode.toDataURL(token, { errorCorrectionLevel: 'M', margin: 1 }),
        expiresAt: new Date(now + 5 * 60 * 1000).toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function checkIn(request, response, next) {
  try {
    if (typeof request.body?.token !== 'string' || request.body.token.length > 4096) {
      response.status(400).json({ error: 'A valid attendance token is required' });
      return;
    }
    let payload;
    try {
      payload = jwt.verify(request.body.token, getJwtSecret());
    } catch (error) {
      if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
        response.status(400).json({ error: 'Attendance QR code is invalid or expired' });
        return;
      }
      throw error;
    }
    if (payload.type !== 'ATTENDANCE' || payload.eventId !== request.params.id || !payload.sub) {
      response.status(400).json({ error: 'Attendance QR code does not match this event' });
      return;
    }

    const registration = await prisma.registration.findUnique({
      where: { id: payload.registrationId },
      include: { event: { select: { id: true, organizerId: true, startDate: true, endDate: true } } },
    });
    if (!registration || registration.studentId !== payload.sub || registration.eventId !== request.params.id) {
      response.status(400).json({ error: 'Attendance QR code is not associated with a valid registration' });
      return;
    }
    if (!canManageEvent(request.user, registration.event.organizerId)) {
      response.status(403).json({ error: 'You can only check in participants for your own events' });
      return;
    }
    if (registration.registrationStatus !== 'ACTIVE' || !['NOT_REQUIRED', 'PAID'].includes(registration.paymentStatus)) {
      response.status(409).json({ error: 'Registration is not eligible for check-in' });
      return;
    }
    const now = new Date();
    if (now < registration.event.startDate || now > registration.event.endDate) {
      response.status(409).json({ error: 'Attendance check-in is only available during the event' });
      return;
    }

    const attendance = await prisma.attendance.create({
      data: {
        eventId: registration.eventId,
        studentId: registration.studentId,
        checkedInBy: request.user.id,
        checkInMethod: 'QR_CODE',
      },
      include: {
        student: { select: { id: true, name: true, studentId: true } },
      },
    });
    await notifyUsers([registration.studentId], {
      title: 'Attendance recorded',
      message: 'Your attendance for this event has been recorded.',
      type: 'ATTENDANCE',
    });
    response.status(201).json({ data: attendance });
  } catch (error) {
    if (error.code === 'P2002') {
      response.status(409).json({ error: 'This participant has already checked in' });
      return;
    }
    next(error);
  }
}

async function getEventAttendance(request) {
  const event = await prisma.event.findUnique({
    where: { id: request.params.id },
    select: { id: true, organizerId: true, title: true },
  });
  if (!event) throw httpError(404, 'Event not found');
  if (!canManageEvent(request.user, event.organizerId)) {
    throw httpError(403, 'You can only view attendance for your own events');
  }
  return event;
}

export async function listAttendance(request, response, next) {
  try {
    const event = await getEventAttendance(request);
    const attendance = await prisma.attendance.findMany({
      where: { eventId: event.id },
      include: { student: { select: { id: true, name: true, email: true, studentId: true } } },
      orderBy: { checkedInAt: 'asc' },
    });
    response.json({ data: attendance });
  } catch (error) {
    next(error);
  }
}

function csvCell(value) {
  const safe = String(value ?? '').replace(/[\r\n]+/g, ' ');
  const protectedValue = /^[=+\-@]/.test(safe) ? `'${safe}` : safe;
  return `"${protectedValue.replace(/"/g, '""')}"`;
}

export async function exportAttendance(request, response, next) {
  try {
    const event = await getEventAttendance(request);
    const attendance = await prisma.attendance.findMany({
      where: { eventId: event.id },
      include: { student: { select: { name: true, email: true, studentId: true } } },
      orderBy: { checkedInAt: 'asc' },
    });
    const rows = [
      ['Name', 'Email', 'Student ID', 'Checked in at'],
      ...attendance.map(({ student, checkedInAt }) => [
        student.name,
        student.email,
        student.studentId || '',
        checkedInAt.toISOString(),
      ]),
    ];
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="attendance-${event.id}.csv"`);
    response.send(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'));
  } catch (error) {
    next(error);
  }
}
