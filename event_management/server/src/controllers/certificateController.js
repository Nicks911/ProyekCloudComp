import { randomBytes, randomUUID } from 'node:crypto';
import { prisma } from '../db.js';
import { notifyUsers } from '../services/notifications.js';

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
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { id: true, title: true, organizerId: true, endDate: true, status: true },
    });
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only issue certificates for your own events' });
      return;
    }
    if (event.status === 'CANCELLED' || event.endDate > new Date()) {
      response.status(409).json({ error: 'Certificates can be issued only after a completed event' });
      return;
    }

    const attendance = await prisma.attendance.findMany({
      where: { eventId: event.id },
      select: { studentId: true },
    });
    const certificates = await prisma.$transaction(attendance.map(({ studentId }) => (
      prisma.certificate.upsert({
        where: { eventId_studentId: { eventId: event.id, studentId } },
        create: {
          eventId: event.id,
          studentId,
          certificateNumber: `CE-${randomBytes(8).toString('hex').toUpperCase()}`,
          verificationCode: randomUUID(),
        },
        update: {},
        include: {
          event: { select: { title: true } },
          student: { select: { id: true, name: true } },
        },
      })
    )));
    await notifyUsers(certificates.map(({ studentId }) => studentId), {
      title: 'Certificate available',
      message: `Your participation certificate for ${event.title} is ready to download.`,
      type: 'CERTIFICATE',
    });
    response.json({ data: certificates });
  } catch (error) {
    next(error);
  }
}

export async function listMyCertificates(request, response, next) {
  try {
    const certificates = await prisma.certificate.findMany({
      where: { studentId: request.user.id },
      include: { event: { select: { id: true, title: true, startDate: true } } },
      orderBy: { issuedAt: 'desc' },
    });
    response.json({ data: certificates });
  } catch (error) {
    next(error);
  }
}

export async function verifyCertificate(request, response, next) {
  try {
    const certificate = await prisma.certificate.findUnique({
      where: { verificationCode: request.params.code },
      include: {
        event: { select: { title: true, startDate: true } },
        student: { select: { name: true } },
      },
    });
    if (!certificate) {
      response.status(404).json({ error: 'Certificate not found' });
      return;
    }
    response.json({
      data: {
        verified: true,
        certificateNumber: certificate.certificateNumber,
        studentName: certificate.student.name,
        eventTitle: certificate.event.title,
        eventDate: certificate.event.startDate,
        issuedAt: certificate.issuedAt,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function downloadCertificate(request, response, next) {
  try {
    const certificate = await prisma.certificate.findUnique({
      where: { id: request.params.id },
      include: {
        event: { select: { title: true, startDate: true } },
        student: { select: { id: true, name: true } },
      },
    });
    if (!certificate || (
      request.user.role !== 'ADMIN'
      && request.user.id !== certificate.student.id
    )) {
      response.status(404).json({ error: 'Certificate not found' });
      return;
    }

    const issued = new Intl.DateTimeFormat('en', { dateStyle: 'long' }).format(certificate.issuedAt);
    const verificationUrl = `${process.env.APP_URL || process.env.CLIENT_URL || ''}/certificates/verify/${certificate.verificationCode}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700"><rect width="100%" height="100%" fill="#f7f7f4"/><rect x="28" y="28" width="944" height="644" rx="20" fill="#fff" stroke="#ef6b43" stroke-width="4"/><text x="500" y="155" text-anchor="middle" font-family="Georgia,serif" font-size="54" fill="#18202b">Certificate of Participation</text><text x="500" y="235" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#667080">This certificate is awarded to</text><text x="500" y="320" text-anchor="middle" font-family="Georgia,serif" font-size="46" fill="#ef6b43">${escapeXml(certificate.student.name)}</text><text x="500" y="390" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#667080">for attending</text><text x="500" y="445" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" fill="#18202b">${escapeXml(certificate.event.title)}</text><text x="500" y="520" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#667080">Issued ${escapeXml(issued)} · ${escapeXml(certificate.certificateNumber)}</text><text x="500" y="585" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#667080">Verify: ${escapeXml(verificationUrl)}</text></svg>`;
    response.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${certificate.certificateNumber}.svg"`);
    response.send(svg);
  } catch (error) {
    next(error);
  }
}
