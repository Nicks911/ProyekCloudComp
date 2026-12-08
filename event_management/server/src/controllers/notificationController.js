import { z } from 'zod';
import { db } from '../db/index.js';
import { commitBatchedWrites, docToObject, toIso } from '../db/helpers.js';
import { notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';

const announcementSchema = z.object({
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(2000),
});

export async function listNotifications(request, response, next) {
  try {
    const snapshot = await db.collection('notifications')
      .where('userId', '==', request.user.id)
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
    const notifications = snapshot.docs.map((doc) => {
      const item = docToObject(doc);
      return {
        ...item,
        createdAt: toIso(item.createdAt),
      };
    });
    response.json({ data: notifications });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(request, response, next) {
  try {
    const ref = db.collection('notifications').doc(request.params.id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().userId !== request.user.id) {
      response.status(404).json({ error: 'Notification not found' });
      return;
    }
    await ref.update({ isRead: true });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsRead(request, response, next) {
  try {
    const snapshot = await db.collection('notifications')
      .where('userId', '==', request.user.id)
      .where('isRead', '==', false)
      .get();
    await commitBatchedWrites(
      snapshot.docs.map((doc) => (batch) => batch.update(doc.ref, { isRead: true })),
    );
    response.status(204).send();
  } catch (error) {
    next(error);
  }
}

export async function sendAnnouncement(request, response, next) {
  try {
    const eventSnap = await db.collection('events').doc(request.params.id).get();
    const event = docToObject(eventSnap);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only send announcements for your own events' });
      return;
    }

    const input = announcementSchema.parse(request.body);
    const regSnap = await db.collection('registrations')
      .where('eventId', '==', event.id)
      .where('registrationStatus', '==', 'ACTIVE')
      .get();
    const studentIds = regSnap.docs.map((doc) => doc.data().studentId);

    await notifyUsers(studentIds, {
      ...input,
      message: `${event.title}: ${input.message}`,
      type: 'ANNOUNCEMENT',
    });
    await publishDomainEvent('announcement.sent', {
      eventId: event.id,
      title: input.title,
      recipientCount: studentIds.length,
    });
    response.status(202).json({ data: { recipients: studentIds.length } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid announcement', details: error.flatten().fieldErrors });
      return;
    }
    next(error);
  }
}
