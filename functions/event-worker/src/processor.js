import nodemailer from 'nodemailer';

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === 'function') return value.toDate();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function createMailerFromEnv(env = process.env) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
}

export function decodePubSubCloudEvent(cloudEvent) {
  const message = cloudEvent?.data?.message;
  if (!message) {
    return { payload: {}, attributes: {} };
  }
  const attributes = message.attributes || {};
  if (!message.data) {
    return { payload: {}, attributes };
  }
  const decoded = Buffer.from(message.data, 'base64').toString('utf8');
  try {
    return { payload: JSON.parse(decoded), attributes };
  } catch {
    return { payload: { raw: decoded }, attributes };
  }
}

async function getUsersMap(db, userIds) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  const map = new Map();
  if (!uniqueIds.length) return map;

  const refs = uniqueIds.map((id) => db.collection('users').doc(id));
  const snaps = await db.getAll(...refs);
  for (const snap of snaps) {
    if (snap.exists) {
      map.set(snap.id, { id: snap.id, ...snap.data() });
    }
  }
  return map;
}

/**
 * Cloud Scheduler / Pub/Sub job:
 * 1. Marks expired PUBLISHED events as COMPLETED.
 * 2. Sends 24-hour upcoming event reminders to active registrants (idempotently).
 */
export async function runScheduledEventJobs({
  db,
  mailer = null,
  now = new Date(),
  reminderWindowHours = 24,
} = {}) {
  const windowEnd = new Date(now.getTime() + reminderWindowHours * 60 * 60 * 1000);
  const publishedSnap = await db.collection('events')
    .where('status', '==', 'PUBLISHED')
    .get();

  let completedEventsCount = 0;
  let remindedEventsCount = 0;
  let notificationsCreated = 0;

  for (const eventDoc of publishedSnap.docs) {
    const event = eventDoc.data();
    const startDate = toDate(event.startDate);
    const endDate = toDate(event.endDate);

    if (endDate && endDate < now) {
      await eventDoc.ref.update({
        status: 'COMPLETED',
        updatedAt: now,
      });
      completedEventsCount += 1;
      continue;
    }

    if (startDate && startDate > now && startDate <= windowEnd && !event.reminderSentAt) {
      const regSnap = await db.collection('registrations')
        .where('eventId', '==', eventDoc.id)
        .where('registrationStatus', '==', 'ACTIVE')
        .get();

      const studentIds = [...new Set(regSnap.docs.map((doc) => doc.data().studentId).filter(Boolean))];
      if (studentIds.length) {
        const batch = db.batch();
        for (const studentId of studentIds) {
          const notifId = `reminder_${eventDoc.id}_${studentId}`;
          const notifRef = db.collection('notifications').doc(notifId);
          batch.set(notifRef, {
            userId: studentId,
            title: `Reminder: ${event.title}`,
            message: `${event.title} starts soon (${startDate.toISOString()}) at ${event.location}.`,
            type: 'REMINDER',
            isRead: false,
            createdAt: now,
          }, { merge: true });
          notificationsCreated += 1;
        }
        await batch.commit();

        if (mailer) {
          const usersMap = await getUsersMap(db, studentIds);
          const recipients = [...usersMap.values()].filter((u) => u.isActive !== false && u.email);
          await Promise.allSettled(recipients.map((recipient) => mailer.sendMail({
            from: process.env.SMTP_FROM,
            to: recipient.email,
            subject: `Reminder: ${event.title}`,
            text: `Hi ${recipient.name},\n\nThis is a reminder that ${event.title} starts at ${startDate.toISOString()} (${event.location}).`,
          })));
        }
      }

      await eventDoc.ref.update({
        reminderSentAt: now,
        updatedAt: now,
      });
      remindedEventsCount += 1;
    }
  }

  await db.collection('auditLogs').add({
    eventType: 'scheduler.event_jobs.completed',
    source: 'cloud-scheduler',
    payload: {
      completedEventsCount,
      remindedEventsCount,
      notificationsCreated,
    },
    processedAt: now,
  });

  return {
    completedEventsCount,
    remindedEventsCount,
    notificationsCreated,
  };
}

/**
 * Pub/Sub domain event consumer: writes immutable audit log entries to Firestore.
 */
export async function recordDomainEventAudit({
  db,
  payload = {},
  attributes = {},
  now = new Date(),
} = {}) {
  const eventType = payload.eventType || attributes.eventType || 'unknown';
  const entry = {
    eventType,
    source: attributes.source || 'campus-events-api',
    payload: payload.payload || payload,
    publishedAt: payload.publishedAt || null,
    processedAt: now,
  };

  const docRef = await db.collection('auditLogs').add(entry);
  return {
    auditId: docRef.id,
    eventType,
  };
}
