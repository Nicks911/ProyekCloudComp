import { z } from 'zod';
import { db } from '../db/index.js';
import { docToObject, isAlreadyExistsError, toDate, toIso } from '../db/helpers.js';

const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional().default(''),
});

export async function submitFeedback(request, response, next) {
  try {
    const input = feedbackSchema.parse(request.body);
    const eventId = request.params.id;
    const studentId = request.user.id;
    const docId = `${eventId}_${studentId}`;

    const [eventSnap, attendanceSnap] = await Promise.all([
      db.collection('events').doc(eventId).get(),
      db.collection('attendances').doc(docId).get(),
    ]);

    const event = docToObject(eventSnap);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (toDate(event.endDate) > new Date()) {
      response.status(409).json({ error: 'Feedback is available after the event ends' });
      return;
    }
    if (!attendanceSnap.exists) {
      response.status(403).json({ error: 'Only attendees can submit feedback' });
      return;
    }

    const now = new Date();
    const record = {
      eventId,
      studentId,
      rating: input.rating,
      comment: input.comment || null,
      createdAt: now,
    };
    await db.collection('feedback').doc(docId).create(record);

    response.status(201).json({
      data: {
        id: docId,
        rating: record.rating,
        comment: record.comment,
        createdAt: toIso(now),
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid feedback', details: error.flatten().fieldErrors });
      return;
    }
    if (isAlreadyExistsError(error)) {
      response.status(409).json({ error: 'You have already submitted feedback for this event' });
      return;
    }
    next(error);
  }
}

export async function listEventFeedback(request, response, next) {
  try {
    const eventSnap = await db.collection('events').doc(request.params.id).get();
    const event = docToObject(eventSnap);
    if (!event || event.status !== 'PUBLISHED') {
      response.status(404).json({ error: 'Event not found' });
      return;
    }

    const snapshot = await db.collection('feedback')
      .where('eventId', '==', request.params.id)
      .orderBy('createdAt', 'desc')
      .get();

    const feedback = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        rating: Number(data.rating),
        comment: data.comment ?? null,
        createdAt: toIso(data.createdAt),
      };
    });

    const count = feedback.length;
    const averageRating = count
      ? feedback.reduce((sum, item) => sum + item.rating, 0) / count
      : null;

    response.json({
      data: {
        averageRating,
        count,
        feedback,
      },
    });
  } catch (error) {
    next(error);
  }
}
