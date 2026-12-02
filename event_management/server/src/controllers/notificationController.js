import { z } from 'zod';
import { prisma } from '../db.js';
import { notifyUsers } from '../services/notifications.js';

const announcementSchema = z.object({
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(2000),
});

export async function listNotifications(request, response, next) {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: request.user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    response.json({ data: notifications });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(request, response, next) {
  try {
    const notification = await prisma.notification.updateMany({
      where: { id: request.params.id, userId: request.user.id },
      data: { isRead: true },
    });
    if (!notification.count) {
      response.status(404).json({ error: 'Notification not found' });
      return;
    }
    response.status(204).send();
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsRead(request, response, next) {
  try {
    await prisma.notification.updateMany({
      where: { userId: request.user.id, isRead: false },
      data: { isRead: true },
    });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
}

export async function sendAnnouncement(request, response, next) {
  try {
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { id: true, title: true, organizerId: true },
    });
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (request.user.role !== 'ADMIN' && event.organizerId !== request.user.id) {
      response.status(403).json({ error: 'You can only send announcements for your own events' });
      return;
    }

    const input = announcementSchema.parse(request.body);
    const registrations = await prisma.registration.findMany({
      where: { eventId: event.id, registrationStatus: 'ACTIVE' },
      select: { studentId: true },
    });
    await notifyUsers(registrations.map(({ studentId }) => studentId), {
      ...input,
      message: `${event.title}: ${input.message}`,
      type: 'ANNOUNCEMENT',
    });
    response.status(202).json({ data: { recipients: registrations.length } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid announcement', details: error.flatten().fieldErrors });
      return;
    }
    next(error);
  }
}
