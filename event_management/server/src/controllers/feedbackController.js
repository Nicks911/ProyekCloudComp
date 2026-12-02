import { z } from 'zod';
import { prisma } from '../db.js';

const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().default(''),
});

export async function submitFeedback(request, response, next) {
  try {
    const input = feedbackSchema.parse(request.body);
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { id: true, endDate: true },
    });
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (event.endDate > new Date()) {
      response.status(409).json({ error: 'Feedback is available after the event ends' });
      return;
    }
    const attendance = await prisma.attendance.findUnique({
      where: { eventId_studentId: { eventId: event.id, studentId: request.user.id } },
    });
    if (!attendance) {
      response.status(403).json({ error: 'Only attendees can submit feedback' });
      return;
    }

    const feedback = await prisma.feedback.create({
      data: {
        eventId: event.id,
        studentId: request.user.id,
        rating: input.rating,
        comment: input.comment || null,
      },
      select: { id: true, rating: true, comment: true, createdAt: true },
    });
    response.status(201).json({ data: feedback });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid feedback', details: error.flatten().fieldErrors });
      return;
    }
    if (error.code === 'P2002') {
      response.status(409).json({ error: 'You have already submitted feedback for this event' });
      return;
    }
    next(error);
  }
}

export async function listEventFeedback(request, response, next) {
  try {
    const event = await prisma.event.findUnique({
      where: { id: request.params.id },
      select: { status: true },
    });
    if (!event || event.status !== 'PUBLISHED') {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    const [summary, feedback] = await Promise.all([
      prisma.feedback.aggregate({
        where: { eventId: request.params.id },
        _avg: { rating: true },
        _count: { rating: true },
      }),
      prisma.feedback.findMany({
        where: { eventId: request.params.id },
        select: { rating: true, comment: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    response.json({
      data: {
        averageRating: summary._avg.rating,
        count: summary._count.rating,
        feedback,
      },
    });
  } catch (error) {
    next(error);
  }
}
