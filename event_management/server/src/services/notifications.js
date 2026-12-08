import nodemailer from 'nodemailer';
import { db } from '../db/index.js';
import { commitBatchedWrites, getMapByIds } from '../db/helpers.js';
import { pushToUser } from './wsHub.js';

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
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueIds.length) return;

  const now = new Date();
  await commitBatchedWrites(
    uniqueIds.map((userId) => (batch) => {
      const ref = db.collection('notifications').doc();
      batch.set(ref, {
        userId,
        title,
        message,
        type,
        isRead: false,
        createdAt: now,
      });
    }),
  );

  for (const userId of uniqueIds) {
    pushToUser(userId, {
      type: 'notification',
      notification: { title, message, type, createdAt: now.toISOString() },
    });
  }

  const mailer = getTransporter();
  if (!mailer) return;

  const usersMap = await getMapByIds('users', uniqueIds);
  const recipients = [...usersMap.values()].filter((user) => user.isActive && user.email);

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
  const snapshot = await db.collection('registrations')
    .where('eventId', '==', eventId)
    .where('registrationStatus', '==', 'ACTIVE')
    .get();

  const studentIds = snapshot.docs.map((doc) => doc.data().studentId);
  await notifyUsers(studentIds, notification);
}
