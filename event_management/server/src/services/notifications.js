import nodemailer from 'nodemailer';
import { prisma } from '../db.js';

let transporter;

function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    });
  }
  return transporter;
}

export async function notifyUsers(userIds, { title, message, type = 'GENERAL', emailSubject = title }) {
  const uniqueIds = [...new Set(userIds)];
  if (!uniqueIds.length) return;

  await prisma.notification.createMany({
    data: uniqueIds.map((userId) => ({ userId, title, message, type })),
  });

  const mailer = getTransporter();
  if (!mailer) return;

  const recipients = await prisma.user.findMany({
    where: { id: { in: uniqueIds }, isActive: true },
    select: { email: true, name: true },
  });

  const results = await Promise.allSettled(recipients.map((recipient) => mailer.sendMail({
    from: process.env.SMTP_FROM,
    to: recipient.email,
    subject: emailSubject,
    text: `${recipient.name},\n\n${message}`,
  })));
  results.forEach((result) => {
    if (result.status === 'rejected') {
      console.error('Email notification delivery failed:', result.reason);
    }
  });
}

export async function notifyEventParticipants(eventId, notification) {
  const registrations = await prisma.registration.findMany({
    where: { eventId, registrationStatus: 'ACTIVE' },
    select: { studentId: true },
  });
  await notifyUsers(registrations.map(({ studentId }) => studentId), notification);
}
