import assert from 'node:assert/strict';
import test from 'node:test';
import { eventInputSchema } from './eventValidator.js';

const validEvent = {
  title: 'Campus technology fair',
  description: 'A technology showcase for students and organizers.',
  category: 'Technology',
  location: 'Main Hall',
  startDate: '2026-12-10T09:00:00+07:00',
  endDate: '2026-12-10T12:00:00+07:00',
  registrationDeadline: '2026-12-09T23:59:00+07:00',
  capacity: '100',
  price: '0',
};

test('event validation accepts a valid event and coerces numeric fields', () => {
  const parsed = eventInputSchema.parse(validEvent);

  assert.equal(parsed.capacity, 100);
  assert.equal(parsed.price, 0);
});

test('event validation rejects an end date before the start date', () => {
  assert.throws(() => eventInputSchema.parse({
    ...validEvent,
    endDate: '2026-12-10T08:00:00+07:00',
  }), /End date must be later than start date/);
});

test('event validation rejects registration after the start date', () => {
  assert.throws(() => eventInputSchema.parse({
    ...validEvent,
    registrationDeadline: '2026-12-10T10:00:00+07:00',
  }), /Registration deadline must be on or before the start date/);
});
