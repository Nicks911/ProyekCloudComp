import { db } from './index.js';

export function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === 'function') return value.toDate();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function toIso(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

export function docToObject(snapshot) {
  if (!snapshot?.exists) return null;
  return { id: snapshot.id, ...snapshot.data() };
}

export function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'default';
}

export function isAlreadyExistsError(error) {
  return error?.code === 6 || error?.code === 'ALREADY_EXISTS';
}

export function isNotFoundError(error) {
  return error?.code === 5 || error?.code === 'NOT_FOUND';
}

/**
 * Fetches documents by ID using Firestore getAll (no 30-item `in` filter limit)
 * and returns a Map keyed by document ID.
 */
export async function getMapByIds(collectionName, ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  const result = new Map();
  if (!uniqueIds.length) return result;

  const refs = uniqueIds.map((id) => db.collection(collectionName).doc(id));
  const snapshots = await db.getAll(...refs);
  for (const snap of snapshots) {
    if (snap.exists) {
      result.set(snap.id, { id: snap.id, ...snap.data() });
    }
  }
  return result;
}

/**
 * Commits an array of batch operations in chunks of 450 (safely below Firestore's 500 write limit).
 */
export async function commitBatchedWrites(operations) {
  const chunkSize = 450;
  for (let index = 0; index < operations.length; index += chunkSize) {
    const batch = db.batch();
    const slice = operations.slice(index, index + chunkSize);
    for (const op of slice) {
      op(batch);
    }
    await batch.commit();
  }
}
