import { EventModel } from '../models/EventModel.js';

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
    if (!event) {
      response.status(404).json({ error: 'Event not found' });
      return;
    }

    response.json({ data: event });
  } catch (error) {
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
