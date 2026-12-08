import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { docToObject, getMapByIds, normalizeKey, toDate, toIso } from '../db/helpers.js';

function formatEvent(raw, categoryMap = null, organizerMap = null) {
  if (!raw) return null;
  const category = categoryMap?.get(raw.categoryId);
  const organizer = organizerMap?.get(raw.organizerId);

  return {
    id: raw.id,
    organizerId: raw.organizerId,
    categoryId: raw.categoryId,
    title: raw.title,
    description: raw.description,
    posterUrl: raw.posterUrl ?? null,
    location: raw.location,
    startDate: toIso(raw.startDate),
    endDate: toIso(raw.endDate),
    capacity: Number(raw.capacity),
    registrationDeadline: toIso(raw.registrationDeadline),
    price: Number(raw.price ?? 0),
    status: raw.status,
    reviewNote: raw.reviewNote ?? null,
    reminderSentAt: toIso(raw.reminderSentAt),
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
    category: category
      ? { id: category.id, name: category.name, description: category.description ?? null }
      : { id: raw.categoryId, name: raw.categoryName || 'General', description: null },
    organizer: organizer
      ? { id: organizer.id, name: organizer.name }
      : { id: raw.organizerId, name: raw.organizerName || 'Organizer' },
    _count: {
      registrations: Number(raw.activeRegistrationsCount ?? 0),
    },
  };
}

async function hydrateEventDocs(docs) {
  const rawEvents = docs.map(docToObject).filter(Boolean);
  if (!rawEvents.length) return [];
  const [categoryMap, organizerMap] = await Promise.all([
    getMapByIds('categories', rawEvents.map((item) => item.categoryId)),
    getMapByIds('users', rawEvents.map((item) => item.organizerId)),
  ]);
  return rawEvents.map((item) => formatEvent(item, categoryMap, organizerMap));
}

async function ensureCategory(categoryName) {
  const cleanName = categoryName.trim();
  const categoryId = normalizeKey(cleanName);
  const ref = db.collection('categories').doc(categoryId);

  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) {
      transaction.create(ref, {
        name: cleanName,
        description: null,
        createdAt: new Date(),
      });
    }
  });

  return { id: categoryId, name: cleanName };
}

export class EventModel {
  static format = formatEvent;

  static async hydrateMany(rawEvents) {
    if (!rawEvents.length) return [];
    const [categoryMap, organizerMap] = await Promise.all([
      getMapByIds('categories', rawEvents.map((item) => item.categoryId)),
      getMapByIds('users', rawEvents.map((item) => item.organizerId)),
    ]);
    return rawEvents.map((item) => formatEvent(item, categoryMap, organizerMap));
  }

  static async findPublished() {
    const snapshot = await db.collection('events')
      .where('status', '==', 'PUBLISHED')
      .where('endDate', '>=', new Date())
      .orderBy('endDate', 'asc')
      .get();

    const events = await hydrateEventDocs(snapshot.docs);
    events.sort((a, b) => toDate(a.startDate).getTime() - toDate(b.startDate).getTime());
    return events;
  }

  static async findById(id) {
    if (!id) return null;
    const snap = await db.collection('events').doc(id).get();
    if (!snap.exists) return null;
    const [hydrated] = await hydrateEventDocs([snap]);
    return hydrated;
  }

  static async findManagedByUser(user) {
    const query = user.role === 'ADMIN'
      ? db.collection('events').orderBy('startDate', 'asc')
      : db.collection('events').where('organizerId', '==', user.id).orderBy('startDate', 'asc');
    const snapshot = await query.get();
    return hydrateEventDocs(snapshot.docs);
  }

  static async findPending() {
    const snapshot = await db.collection('events')
      .where('status', '==', 'PENDING_APPROVAL')
      .orderBy('createdAt', 'asc')
      .get();
    return hydrateEventDocs(snapshot.docs);
  }

  static async create({ organizerId, category, ...input }) {
    const [categoryDoc, organizerSnap] = await Promise.all([
      ensureCategory(category),
      db.collection('users').doc(organizerId).get(),
    ]);
    const now = new Date();
    const eventId = randomUUID();
    const record = {
      organizerId,
      organizerName: organizerSnap.exists ? organizerSnap.data().name : 'Organizer',
      categoryId: categoryDoc.id,
      categoryName: categoryDoc.name,
      title: input.title,
      description: input.description,
      posterUrl: input.posterUrl || null,
      posterObjectPath: null,
      location: input.location,
      startDate: toDate(input.startDate),
      endDate: toDate(input.endDate),
      registrationDeadline: toDate(input.registrationDeadline),
      capacity: Number(input.capacity),
      price: Number(input.price ?? 0),
      status: 'DRAFT',
      reviewNote: null,
      activeRegistrationsCount: 0,
      reminderSentAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection('events').doc(eventId).create(record);
    return formatEvent({ id: eventId, ...record });
  }

  static async update(id, { category, ...input }) {
    const patch = {
      ...input,
      updatedAt: new Date(),
    };

    if (input.startDate !== undefined) patch.startDate = toDate(input.startDate);
    if (input.endDate !== undefined) patch.endDate = toDate(input.endDate);
    if (input.registrationDeadline !== undefined) patch.registrationDeadline = toDate(input.registrationDeadline);
    if (input.capacity !== undefined) patch.capacity = Number(input.capacity);
    if (input.price !== undefined) patch.price = Number(input.price);

    if (category) {
      const categoryDoc = await ensureCategory(category);
      patch.categoryId = categoryDoc.id;
      patch.categoryName = categoryDoc.name;
    }

    await db.collection('events').doc(id).update(patch);
    return EventModel.findById(id);
  }

  static async cancel(id) {
    await db.collection('events').doc(id).update({
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
    return EventModel.findById(id);
  }
}
