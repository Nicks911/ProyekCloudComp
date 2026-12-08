import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { db } from '../db/index.js';
import { docToObject, getMapByIds, isAlreadyExistsError, toDate, toIso } from '../db/helpers.js';
import { getJwtSecret } from '../middleware/auth.js';
import { notifyUsers } from '../services/notifications.js';
import { httpError } from '../utils/httpError.js';

function canManageEvent(user, organizerId) {
  return user.role === 'ADMIN' || user.id === organizerId;
}

export async function createAttendanceToken(request, response, next) {
  try {
    const regId = `${request.params.id}_${request.user.id}`;
    const [regSnap, eventSnap] = await Promise.all([
      db.collection('registrations').doc(regId).get(),
      db.collection('events').doc(request.params.id).get(),
    ]);
    const registration = docToObject(regSnap);
    const event = docToObject(eventSnap);

    if (!registration || !event || registration.registrationStatus !== 'ACTIVE') {
      response.status(403).json({ error: 'An active registration is required to check in' });
      return;
    }
    if (!['NOT_REQUIRED', 'PAID'].includes(registration.paymentStatus)) {
      response.status(403).json({ error: 'Payment must be completed before check-in' });
      return;
    }

    const now = Date.now();
    const startMs = toDate(event.startDate).getTime();
    const endMs = toDate(event.endDate).getTime();
    if (now < startMs || now > endMs) {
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

    const [regSnap, eventSnap, studentSnap] = await Promise.all([
      db.collection('registrations').doc(payload.registrationId).get(),
      db.collection('events').doc(request.params.id).get(),
      db.collection('users').doc(payload.sub).get(),
    ]);
    const registration = docToObject(regSnap);
    const event = docToObject(eventSnap);

    if (!registration || !event || registration.studentId !== payload.sub || registration.eventId !== request.params.id) {
      response.status(400).json({ error: 'Attendance QR code is not associated with a valid registration' });
      return;
    }
    if (!canManageEvent(request.user, event.organizerId)) {
      response.status(403).json({ error: 'You can only check in participants for your own events' });
      return;
    }
    if (registration.registrationStatus !== 'ACTIVE' || !['NOT_REQUIRED', 'PAID'].includes(registration.paymentStatus)) {
      response.status(409).json({ error: 'Registration is not eligible for check-in' });
      return;
    }

    const now = new Date();
    if (now < toDate(event.startDate) || now > toDate(event.endDate)) {
      response.status(409).json({ error: 'Attendance check-in is only available during the event' });
      return;
    }

    const attendanceId = `${registration.eventId}_${registration.studentId}`;
    const attendanceRecord = {
      eventId: registration.eventId,
      studentId: registration.studentId,
      checkedInAt: now,
      checkedInBy: request.user.id,
      checkInMethod: 'QR_CODE',
    };
    await db.collection('attendances').doc(attendanceId).create(attendanceRecord);

    await notifyUsers([registration.studentId], {
      title: 'Attendance recorded',
      message: 'Your attendance for this event has been recorded.',
      type: 'ATTENDANCE',
    });

    const student = docToObject(studentSnap);
    response.status(201).json({
      data: {
        id: attendanceId,
        ...attendanceRecord,
        checkedInAt: toIso(now),
        student: student
          ? { id: student.id, name: student.name, studentId: student.studentId ?? null }
          : { id: registration.studentId, name: 'Student', studentId: null },
      },
    });
  } catch (error) {
    if (isAlreadyExistsError(error)) {
      response.status(409).json({ error: 'This participant has already checked in' });
      return;
    }
    next(error);
  }
}

async function getEventAttendance(request) {
  const eventSnap = await db.collection('events').doc(request.params.id).get();
  const event = docToObject(eventSnap);
  if (!event) throw httpError(404, 'Event not found');
  if (!canManageEvent(request.user, event.organizerId)) {
    throw httpError(403, 'You can only view attendance for your own events');
  }
  return event;
}

export async function listAttendance(request, response, next) {
  try {
    const event = await getEventAttendance(request);
    const snapshot = await db.collection('attendances')
      .where('eventId', '==', event.id)
      .orderBy('checkedInAt', 'asc')
      .get();
    const records = snapshot.docs.map(docToObject);
    const studentMap = await getMapByIds('users', records.map((item) => item.studentId));

    response.json({
      data: records.map((item) => {
        const student = studentMap.get(item.studentId);
        return {
          ...item,
          checkedInAt: toIso(item.checkedInAt),
          student: student
            ? { id: student.id, name: student.name, email: student.email, studentId: student.studentId ?? null }
            : { id: item.studentId, name: 'Student', email: '', studentId: null },
        };
      }),
    });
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
    const snapshot = await db.collection('attendances')
      .where('eventId', '==', event.id)
      .orderBy('checkedInAt', 'asc')
      .get();
    const records = snapshot.docs.map(docToObject);
    const studentMap = await getMapByIds('users', records.map((item) => item.studentId));

    const rows = [
      ['Name', 'Email', 'Student ID', 'Checked in at'],
      ...records.map((item) => {
        const student = studentMap.get(item.studentId) || {};
        return [
          student.name || '',
          student.email || '',
          student.studentId || '',
          toIso(item.checkedInAt) || '',
        ];
      }),
    ];
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="attendance-${event.id}.csv"`);
    response.send(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'));
  } catch (error) {
    next(error);
  }
}
