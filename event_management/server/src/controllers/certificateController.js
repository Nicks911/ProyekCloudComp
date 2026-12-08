import { randomBytes, randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { docToObject, getMapByIds, isAlreadyExistsError, toDate, toIso } from '../db/helpers.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (character) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    "'": '&apos;',
    '"': '&quot;',
  })[character]);
}

export async function issueCertificates(request, response, next) {
  try {
    const eventSnap = await db.collection('events').doc(request.params.id).get();
    const event = docToObject(eventSnap);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only issue certificates for your own events' });
      return;
    }
    if (event.status === 'CANCELLED' || toDate(event.endDate) > new Date()) {
      response.status(409).json({ error: 'Certificates can be issued only after a completed event' });
      return;
    }

    const attendanceSnap = await db.collection('attendances')
      .where('eventId', '==', event.id)
      .get();
    const attendeeIds = attendanceSnap.docs.map((doc) => doc.data().studentId);
    if (!attendeeIds.length) {
      response.json({ data: [] });
      return;
    }

    const certIds = attendeeIds.map((studentId) => `${event.id}_${studentId}`);
    const [existingCertsMap, studentMap] = await Promise.all([
      getMapByIds('certificates', certIds),
      getMapByIds('users', attendeeIds),
    ]);

    const certificates = [];
    for (const studentId of attendeeIds) {
      const certId = `${event.id}_${studentId}`;
      let cert = existingCertsMap.get(certId);
      if (!cert) {
        const record = {
          eventId: event.id,
          studentId,
          certificateNumber: `CE-${randomBytes(8).toString('hex').toUpperCase()}`,
          issuedAt: new Date(),
          fileUrl: null,
          verificationCode: randomUUID(),
        };
        try {
          await db.collection('certificates').doc(certId).create(record);
          cert = { id: certId, ...record };
        } catch (error) {
          if (isAlreadyExistsError(error)) {
            cert = docToObject(await db.collection('certificates').doc(certId).get());
          } else {
            throw error;
          }
        }
      }

      const student = studentMap.get(studentId);
      certificates.push({
        ...cert,
        issuedAt: toIso(cert.issuedAt),
        event: { title: event.title },
        student: student
          ? { id: student.id, name: student.name }
          : { id: studentId, name: 'Student' },
      });
    }

    await notifyUsers(certificates.map(({ studentId }) => studentId), {
      title: 'Certificate available',
      message: `Your participation certificate for ${event.title} is ready to download.`,
      type: 'CERTIFICATE',
    });
    await publishDomainEvent('certificates.issued', {
      eventId: event.id,
      count: certificates.length,
    });
    response.json({ data: certificates });
  } catch (error) {
    next(error);
  }
}

export async function listMyCertificates(request, response, next) {
  try {
    const snapshot = await db.collection('certificates')
      .where('studentId', '==', request.user.id)
      .orderBy('issuedAt', 'desc')
      .get();
    const certs = snapshot.docs.map(docToObject);
    const eventMap = await getMapByIds('events', certs.map((item) => item.eventId));

    response.json({
      data: certs.map((cert) => {
        const event = eventMap.get(cert.eventId);
        return {
          ...cert,
          issuedAt: toIso(cert.issuedAt),
          event: event
            ? { id: event.id, title: event.title, startDate: toIso(event.startDate) }
            : { id: cert.eventId, title: 'Event', startDate: null },
        };
      }),
    });
  } catch (error) {
    next(error);
  }
}

export async function verifyCertificate(request, response, next) {
  try {
    const snapshot = await db.collection('certificates')
      .where('verificationCode', '==', request.params.code)
      .limit(1)
      .get();
    if (snapshot.empty) {
      response.status(404).json({ error: 'Certificate not found' });
      return;
    }

    const certificate = docToObject(snapshot.docs[0]);
    const [eventSnap, studentSnap] = await Promise.all([
      db.collection('events').doc(certificate.eventId).get(),
      db.collection('users').doc(certificate.studentId).get(),
    ]);
    const event = docToObject(eventSnap);
    const student = docToObject(studentSnap);

    response.json({
      data: {
        verified: true,
        certificateNumber: certificate.certificateNumber,
        studentName: student?.name || 'Student',
        eventTitle: event?.title || 'Event',
        eventDate: toIso(event?.startDate),
        issuedAt: toIso(certificate.issuedAt),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function downloadCertificate(request, response, next) {
  try {
    const certSnap = await db.collection('certificates').doc(request.params.id).get();
    const certificate = docToObject(certSnap);
    if (!certificate || (
      request.user.role !== 'ADMIN'
      && request.user.id !== certificate.studentId
    )) {
      response.status(404).json({ error: 'Certificate not found' });
      return;
    }

    const [eventSnap, studentSnap] = await Promise.all([
      db.collection('events').doc(certificate.eventId).get(),
      db.collection('users').doc(certificate.studentId).get(),
    ]);
    const event = docToObject(eventSnap);
    const student = docToObject(studentSnap);

    const issuedDate = toDate(certificate.issuedAt) || new Date();
    const issued = new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(issuedDate);
    const verificationUrl = `${process.env.APP_URL || process.env.CLIENT_URL || ''}/certificates/verify/${certificate.verificationCode}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700"><rect width="100%" height="100%" fill="#f7f7f4"/><rect x="28" y="28" width="944" height="644" rx="20" fill="#fff" stroke="#ef6b43" stroke-width="4"/><text x="500" y="155" text-anchor="middle" font-family="Georgia,serif" font-size="54" fill="#18202b">Certificate of Participation</text><text x="500" y="235" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#667080">This certificate is awarded to</text><text x="500" y="320" text-anchor="middle" font-family="Georgia,serif" font-size="46" fill="#ef6b43">${escapeXml(student?.name || 'Student')}</text><text x="500" y="390" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#667080">for attending</text><text x="500" y="445" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" fill="#18202b">${escapeXml(event?.title || 'Campus Event')}</text><text x="500" y="520" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#667080">Issued ${escapeXml(issued)} · ${escapeXml(certificate.certificateNumber)}</text><text x="500" y="585" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#667080">Verify: ${escapeXml(verificationUrl)}</text></svg>`;
    response.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${certificate.certificateNumber}.svg"`);
    response.send(svg);
  } catch (error) {
    next(error);
  }
}
