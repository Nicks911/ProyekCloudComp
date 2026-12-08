import { FieldValue, Firestore } from '@google-cloud/firestore';
import { MemoryFirestore } from './memoryStore.js';

function resolveDbMode() {
  const requested = (process.env.DATA_BACKEND || '').trim().toLowerCase();
  if (requested === 'memory') return 'memory';
  if (process.env.NODE_ENV === 'test' && requested !== 'firestore') return 'memory';
  if (process.env.FIRESTORE_EMULATOR_HOST?.trim()) return 'firestore-emulator';
  if (
    requested === 'firestore'
    || process.env.GOOGLE_CLOUD_PROJECT?.trim()
    || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  ) {
    return 'firestore';
  }
  return 'memory';
}

const dbMode = resolveDbMode();
const memoryStore = new MemoryFirestore();

function createFirestoreClient() {
  const options = {};
  const projectId = process.env.GOOGLE_CLOUD_PROJECT?.trim();
  const databaseId = process.env.FIRESTORE_DATABASE_ID?.trim();
  if (projectId) {
    options.projectId = projectId;
  }
  if (databaseId) {
    options.databaseId = databaseId;
  }
  options.ignoreUndefinedProperties = true;
  return new Firestore(options);
}

export const db = dbMode === 'memory' ? memoryStore : createFirestoreClient();

export function getDbMode() {
  return dbMode;
}

export function incrementValue(delta) {
  if (dbMode === 'memory') {
    return { __firestoreOp: 'increment', delta };
  }
  return FieldValue.increment(delta);
}

export function deleteFieldValue() {
  if (dbMode === 'memory') {
    return { __firestoreOp: 'delete' };
  }
  return FieldValue.delete();
}

export function resetMemoryDb() {
  if (dbMode === 'memory') {
    memoryStore.clear();
  }
}

export async function checkDbReady() {
  if (dbMode === 'memory') return true;
  await db.collection('_health').limit(1).get();
  return true;
}
