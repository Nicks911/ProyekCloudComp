import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { db } from '../db/index.js';
import { EventModel } from '../models/EventModel.js';
import { notifyEventParticipants, notifyUsers } from '../services/notifications.js';
import { publishDomainEvent } from '../services/pubsub.js';
import { deletePosterObject, savePoster } from '../services/storage.js';
import { generateEventDescription } from '../services/vertexAi.js';
import { eventInputSchema } from '../validators/eventValidator.js';

function serializeEventInput(input) {
  return {
    ...input,
    startDate: new Date(input.startDate),
    endDate: new Date(input.endDate),
    registrationDeadline: new Date(input.registrationDeadline),
    price: Number(input.price),
    posterUrl: input.posterUrl || null,
  };
}

function canManageEvent(user, event) {
  return user.role === 'ADMIN' || event.organizerId === user.id;
}

function validationError(response, error) {
  if (!(error instanceof z.ZodError)) return false;
  response.status(400).json({ error: 'Invalid event data', details: error.flatten().fieldErrors });
  return true;
}

export async function listPublishedEvents(_request, response, next) {
  try {
    const events = await EventModel.findPublished();
    response.json({ data: events });
  } catch (error) {
    next(error);
  }
}

export async function getEvent(request, response, next) {
  try {
    const event = await EventModel.findById(request.params.id);
    if (!event || event.status !== 'PUBLISHED') {
      response.status(404).json({ error: 'Event not found' });
      return;
    }

    response.json({ data: event });
  } catch (error) {
    next(error);
  }
}

export async function submitEvent(request, response, next) {
  try {
    const event = await EventModel.findById(request.params.id);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (!canManageEvent(request.user, event)) {
      response.status(403).json({ error: 'You can only manage your own events' });
      return;
    }
    if (event.status !== 'DRAFT' && event.status !== 'REJECTED') {
      response.status(409).json({ error: 'Only draft or rejected events can be submitted' });
      return;
    }
    if (request.user.role !== 'ADMIN') {
      const profileSnap = await db.collection('organizerProfiles').doc(request.user.id).get();
      if (!profileSnap.exists || profileSnap.data().approvalStatus !== 'APPROVED') {
        response.status(403).json({ error: 'Organizer approval is required before submitting events' });
        return;
      }
    }

    const updated = await EventModel.update(event.id, {
      status: 'PENDING_APPROVAL',
      reviewNote: null,
    });
    await publishDomainEvent('event.submitted', { eventId: event.id, organizerId: event.organizerId });
    response.json({ data: updated });
  } catch (error) {
    next(error);
  }
}

export async function listPendingEvents(_request, response, next) {
  try {
    const events = await EventModel.findPending();
    response.json({ data: events });
  } catch (error) {
    next(error);
  }
}

export async function reviewEvent(request, response, next) {
  try {
    if (!['approve', 'reject'].includes(request.params.decision)) {
      response.status(400).json({ error: 'Decision must be approve or reject' });
      return;
    }
    const event = await EventModel.findById(request.params.id);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (event.status !== 'PENDING_APPROVAL') {
      response.status(409).json({ error: 'Only pending events can be reviewed' });
      return;
    }

    const decision = request.params.decision;
    const reviewNote = typeof request.body?.note === 'string' ? request.body.note.trim().slice(0, 1000) : '';
    const updated = await EventModel.update(event.id, {
      status: decision === 'approve' ? 'PUBLISHED' : 'REJECTED',
      reviewNote: decision === 'reject' ? reviewNote || 'Event was not approved' : null,
    });
    await notifyUsers([event.organizerId], {
      title: `Event ${decision === 'approve' ? 'approved' : 'rejected'}`,
      message: decision === 'approve'
        ? `${event.title} is now visible to students.`
        : `${event.title} was not approved: ${updated.reviewNote}`,
      type: 'EVENT_REVIEW',
    });
    await publishDomainEvent(decision === 'approve' ? 'event.published' : 'event.rejected', {
      eventId: event.id,
      organizerId: event.organizerId,
      title: event.title,
    });
    response.json({ data: updated });
  } catch (error) {
    next(error);
  }
}

export async function setEventPoster(request, response, next) {
  try {
    const event = await EventModel.findById(request.params.id);
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (!canManageEvent(request.user, event)) {
      response.status(403).json({ error: 'You can only manage your own events' });
      return;
    }
    if (!request.file) {
      response.status(400).json({ error: 'Choose an image to upload' });
      return;
    }

    const detectedType = await fileTypeFromBuffer(request.file.buffer);
    if (!detectedType || !['image/jpeg', 'image/png', 'image/webp'].includes(detectedType.mime)) {
      response.status(400).json({ error: 'Poster must contain a valid JPEG, PNG, or WebP image' });
      return;
    }

    const rawSnap = await db.collection('events').doc(event.id).get();
    const previousObjectPath = rawSnap.exists ? rawSnap.data().posterObjectPath : null;
    const stored = await savePoster({
      eventId: event.id,
      buffer: request.file.buffer,
      mimeType: detectedType.mime,
      extension: detectedType.ext,
    });

    let updated;
    try {
      updated = await EventModel.update(event.id, {
        posterUrl: stored.posterUrl,
        posterObjectPath: stored.posterObjectPath,
        ...(event.status === 'PUBLISHED' && request.user.role !== 'ADMIN'
          ? { status: 'PENDING_APPROVAL', reviewNote: null }
          : {}),
      });
    } catch (error) {
      await deletePosterObject(stored.posterObjectPath);
      throw error;
    }

    if (previousObjectPath && previousObjectPath !== stored.posterObjectPath) {
      await deletePosterObject(previousObjectPath);
    }

    await publishDomainEvent('poster.uploaded', {
      eventId: event.id,
      objectPath: stored.posterObjectPath,
      storageBackend: stored.storageBackend,
    });

    response.json({ data: updated });
  } catch (error) {
    next(error);
  }
}

export async function generateDescription(request, response, next) {
  try {
    const result = await generateEventDescription(request.body, {
      organizerId: request.user.id,
    });
    response.json({ data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: 'Invalid AI generation prompt', details: error.flatten().fieldErrors });
      return;
    }
    next(error);
  }
}

export async function listManagedEvents(request, response, next) {
  try {
    const events = await EventModel.findManagedByUser(request.user);
    response.json({ data: events });
  } catch (error) {
    next(error);
  }
}

export async function createEvent(request, response, next) {
  try {
    const input = eventInputSchema.parse(request.body);
    const event = await EventModel.create({
      organizerId: request.user.id,
      ...serializeEventInput(input),
    });
    response.status(201).json({ data: event });
  } catch (error) {
    if (validationError(response, error)) return;
    next(error);
  }
}

export async function updateEvent(request, response, next) {
  try {
    const currentEvent = await EventModel.findById(request.params.id);
    if (!currentEvent) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (!canManageEvent(request.user, currentEvent)) {
      response.status(403).json({ error: 'You can only manage your own events' });
      return;
    }

    const input = eventInputSchema.parse(request.body);
    const activeSnap = await db.collection('registrations')
      .where('eventId', '==', currentEvent.id)
      .where('registrationStatus', '==', 'ACTIVE')
      .count()
      .get();
    const activeRegistrations = activeSnap.data().count;

    if (input.capacity < activeRegistrations) {
      response.status(409).json({ error: 'Capacity cannot be lower than the active registration count' });
      return;
    }
    if (activeRegistrations && Number(input.price) !== Number(currentEvent.price)) {
      response.status(409).json({ error: 'Price cannot change while active registrations exist' });
      return;
    }

    const event = await EventModel.update(request.params.id, {
      ...serializeEventInput(input),
      ...(currentEvent.status === 'PUBLISHED' && request.user.role !== 'ADMIN'
        ? { status: 'PENDING_APPROVAL', reviewNote: null }
        : {}),
    });
    response.json({ data: event });
  } catch (error) {
    if (validationError(response, error)) return;
    next(error);
  }
}

export async function cancelEvent(request, response, next) {
  try {
    const currentEvent = await EventModel.findById(request.params.id);
    if (!currentEvent) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }
    if (!canManageEvent(request.user, currentEvent)) {
      response.status(403).json({ error: 'You can only manage your own events' });
      return;
    }
    if (currentEvent.status === 'CANCELLED') {
      response.json({ data: currentEvent });
      return;
    }

    const event = await EventModel.cancel(request.params.id);
    await notifyEventParticipants(event.id, {
      title: 'Event cancelled',
      message: `${event.title} has been cancelled by its organizer.`,
      type: 'EVENT_UPDATE',
    });
    await publishDomainEvent('event.cancelled', {
      eventId: event.id,
      title: event.title,
      organizerId: event.organizerId,
    });
    response.json({ data: event });
  } catch (error) {
    next(error);
  }
}
