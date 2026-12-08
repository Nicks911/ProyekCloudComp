import { randomUUID } from 'node:crypto';

function cloneValue(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && typeof value === 'object') {
    if (typeof value.toDate === 'function') return new Date(value.toDate().getTime());
    if (value.__firestoreOp) return { ...value };
    const copy = {};
    for (const [key, item] of Object.entries(value)) {
      copy[key] = cloneValue(item);
    }
    return copy;
  }
  return value;
}

function getFieldValue(record, fieldPath) {
  return fieldPath.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), record);
}

function toComparable(value) {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === 'object' && typeof value.toDate === 'function') {
    return value.toDate().getTime();
  }
  return value;
}

function matchesFilter(record, { field, op, value }) {
  const actual = toComparable(getFieldValue(record, field));
  const expected = Array.isArray(value) ? value.map(toComparable) : toComparable(value);

  switch (op) {
    case '==':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '<':
      return actual !== undefined && actual !== null && actual < expected;
    case '<=':
      return actual !== undefined && actual !== null && actual <= expected;
    case '>':
      return actual !== undefined && actual !== null && actual > expected;
    case '>=':
      return actual !== undefined && actual !== null && actual >= expected;
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'array-contains':
      return Array.isArray(actual) && actual.includes(expected);
    default:
      throw new Error(`Unsupported Firestore query operator in memory store: ${op}`);
  }
}

function compareValues(a, b) {
  const ca = toComparable(a);
  const cb = toComparable(b);
  if (ca === cb) return 0;
  if (ca === undefined || ca === null) return -1;
  if (cb === undefined || cb === null) return 1;
  return ca < cb ? -1 : 1;
}

function applyFieldMutations(target, patch) {
  const next = cloneValue(target);
  for (const [key, val] of Object.entries(patch)) {
    if (val && typeof val === 'object' && val.__firestoreOp === 'increment') {
      const current = typeof next[key] === 'number' ? next[key] : 0;
      next[key] = current + val.delta;
    } else if (val && typeof val === 'object' && val.__firestoreOp === 'delete') {
      delete next[key];
    } else {
      next[key] = cloneValue(val);
    }
  }
  return next;
}

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

class MemoryDocumentSnapshot {
  constructor(ref, rawData) {
    this.ref = ref;
    this.id = ref.id;
    this._data = rawData ? cloneValue(rawData) : undefined;
    this.exists = Boolean(rawData);
  }

  data() {
    return this._data ? cloneValue(this._data) : undefined;
  }

  get(fieldPath) {
    return this._data ? getFieldValue(this._data, fieldPath) : undefined;
  }
}

class MemoryQuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.size = docs.length;
    this.empty = docs.length === 0;
  }

  forEach(callback) {
    this.docs.forEach(callback);
  }
}

class MemoryQuery {
  constructor(store, collectionPath, filters = [], orders = [], limitCount = null) {
    this._store = store;
    this._collectionPath = collectionPath;
    this._filters = filters;
    this._orders = orders;
    this._limitCount = limitCount;
  }

  where(field, op, value) {
    return new MemoryQuery(
      this._store,
      this._collectionPath,
      [...this._filters, { field, op, value }],
      this._orders,
      this._limitCount,
    );
  }

  orderBy(field, direction = 'asc') {
    return new MemoryQuery(
      this._store,
      this._collectionPath,
      this._filters,
      [...this._orders, { field, direction }],
      this._limitCount,
    );
  }

  limit(count) {
    return new MemoryQuery(
      this._store,
      this._collectionPath,
      this._filters,
      this._orders,
      count,
    );
  }

  count() {
    return {
      get: async () => {
        const snapshot = await this.get();
        return {
          data: () => ({ count: snapshot.size }),
        };
      },
    };
  }

  async get() {
    const bucket = this._store._getBucket(this._collectionPath);
    let entries = [...bucket.entries()]
      .filter(([, data]) => this._filters.every((filter) => matchesFilter(data, filter)));

    if (this._orders.length) {
      entries.sort(([, a], [, b]) => {
        for (const { field, direction } of this._orders) {
          const cmp = compareValues(getFieldValue(a, field), getFieldValue(b, field));
          if (cmp !== 0) return direction === 'desc' ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (typeof this._limitCount === 'number') {
      entries = entries.slice(0, this._limitCount);
    }

    const docs = entries.map(([id, data]) => (
      new MemoryDocumentSnapshot(new MemoryDocumentReference(this._store, this._collectionPath, id), data)
    ));
    return new MemoryQuerySnapshot(docs);
  }
}

class MemoryDocumentReference {
  constructor(store, collectionPath, id) {
    this._store = store;
    this._collectionPath = collectionPath;
    this.id = id;
    this.path = `${collectionPath}/${id}`;
  }

  collection(subcollectionName) {
    return new MemoryCollectionReference(this._store, `${this.path}/${subcollectionName}`);
  }

  async get() {
    const bucket = this._store._getBucket(this._collectionPath);
    return new MemoryDocumentSnapshot(this, bucket.get(this.id));
  }

  async set(data, options = {}) {
    const bucket = this._store._getBucket(this._collectionPath);
    if (options.merge && bucket.has(this.id)) {
      bucket.set(this.id, applyFieldMutations(bucket.get(this.id), data));
    } else {
      bucket.set(this.id, applyFieldMutations({}, data));
    }
  }

  async create(data) {
    const bucket = this._store._getBucket(this._collectionPath);
    if (bucket.has(this.id)) {
      throw makeError(6, `Document already exists: ${this.path}`);
    }
    bucket.set(this.id, applyFieldMutations({}, data));
  }

  async update(data) {
    const bucket = this._store._getBucket(this._collectionPath);
    if (!bucket.has(this.id)) {
      throw makeError(5, `Document not found: ${this.path}`);
    }
    bucket.set(this.id, applyFieldMutations(bucket.get(this.id), data));
  }

  async delete() {
    const bucket = this._store._getBucket(this._collectionPath);
    bucket.delete(this.id);
  }
}

class MemoryCollectionReference extends MemoryQuery {
  constructor(store, collectionPath) {
    super(store, collectionPath);
  }

  doc(id) {
    return new MemoryDocumentReference(this._store, this._collectionPath, id || randomUUID());
  }

  async add(data) {
    const ref = this.doc();
    await ref.create(data);
    return ref;
  }
}

class MemoryWriteBatch {
  constructor(store) {
    this._store = store;
    this._ops = [];
  }

  set(ref, data, options) {
    this._ops.push({ type: 'set', ref, data: cloneValue(data), options });
    return this;
  }

  create(ref, data) {
    this._ops.push({ type: 'create', ref, data: cloneValue(data) });
    return this;
  }

  update(ref, data) {
    this._ops.push({ type: 'update', ref, data: cloneValue(data) });
    return this;
  }

  delete(ref) {
    this._ops.push({ type: 'delete', ref });
    return this;
  }

  async commit() {
    // Validate pre-conditions before applying any writes so batches/transactions stay atomic.
    for (const op of this._ops) {
      const bucket = this._store._getBucket(op.ref._collectionPath);
      if (op.type === 'create' && bucket.has(op.ref.id)) {
        throw makeError(6, `Document already exists: ${op.ref.path}`);
      }
      if (op.type === 'update' && !bucket.has(op.ref.id)) {
        throw makeError(5, `Document not found: ${op.ref.path}`);
      }
    }

    for (const op of this._ops) {
      if (op.type === 'set') await op.ref.set(op.data, op.options);
      else if (op.type === 'create') await op.ref.create(op.data);
      else if (op.type === 'update') await op.ref.update(op.data);
      else if (op.type === 'delete') await op.ref.delete();
    }
  }
}

class MemoryTransaction {
  constructor(store) {
    this._store = store;
    this._batch = new MemoryWriteBatch(store);
    this._hasWritten = false;
  }

  async get(target) {
    if (this._hasWritten) {
      throw new Error('Firestore transactions require all reads to be executed before all writes.');
    }
    return target.get();
  }

  async getAll(...refs) {
    if (this._hasWritten) {
      throw new Error('Firestore transactions require all reads to be executed before all writes.');
    }
    return this._store.getAll(...refs);
  }

  set(ref, data, options) {
    this._hasWritten = true;
    this._batch.set(ref, data, options);
    return this;
  }

  create(ref, data) {
    this._hasWritten = true;
    this._batch.create(ref, data);
    return this;
  }

  update(ref, data) {
    this._hasWritten = true;
    this._batch.update(ref, data);
    return this;
  }

  delete(ref) {
    this._hasWritten = true;
    this._batch.delete(ref);
    return this;
  }

  async _commit() {
    await this._batch.commit();
  }
}

export class MemoryFirestore {
  constructor() {
    this._collections = new Map();
  }

  _getBucket(collectionPath) {
    if (!this._collections.has(collectionPath)) {
      this._collections.set(collectionPath, new Map());
    }
    return this._collections.get(collectionPath);
  }

  clear() {
    this._collections.clear();
  }

  collection(collectionPath) {
    return new MemoryCollectionReference(this, collectionPath);
  }

  doc(docPath) {
    const parts = docPath.split('/').filter(Boolean);
    if (parts.length < 2 || parts.length % 2 !== 0) {
      throw new Error(`Invalid document path: ${docPath}`);
    }
    const id = parts.pop();
    return new MemoryDocumentReference(this, parts.join('/'), id);
  }

  async getAll(...refs) {
    return Promise.all(refs.map((ref) => ref.get()));
  }

  batch() {
    return new MemoryWriteBatch(this);
  }

  async runTransaction(updateFunction) {
    const tx = new MemoryTransaction(this);
    const result = await updateFunction(tx);
    await tx._commit();
    return result;
  }
}
