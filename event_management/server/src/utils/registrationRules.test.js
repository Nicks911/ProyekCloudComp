import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRegistrationAllowed } from './registrationRules.js';

const event = {
  status: 'PUBLISHED',
  registrationDeadline: new Date('2026-12-10T12:00:00Z'),
  capacity: 2,
  activeRegistrationCount: 1,
};
const now = new Date('2026-12-09T12:00:00Z');

test('allows an active event with space before the deadline', () => {
  assert.doesNotThrow(() => assertRegistrationAllowed(event, null, now));
});

test('rejects registration after the deadline', () => {
  assert.throws(
    () => assertRegistrationAllowed({ ...event, registrationDeadline: new Date('2026-12-08T12:00:00Z') }, null, now),
    (error) => error.status === 409 && /deadline has passed/.test(error.message),
  );
});

test('rejects registration at the exact deadline', () => {
  assert.throws(
    () => assertRegistrationAllowed(event, null, event.registrationDeadline),
    (error) => error.status === 409 && /deadline has passed/.test(error.message),
  );
});

test('rejects full events and duplicate registrations', () => {
  assert.throws(
    () => assertRegistrationAllowed({ ...event, activeRegistrationCount: 2 }, null, now),
    /reached capacity/,
  );
  assert.throws(
    () => assertRegistrationAllowed(event, { registrationStatus: 'ACTIVE' }, now),
    /already registered/,
  );
});

test('rejects events that are not published', () => {
  assert.throws(
    () => assertRegistrationAllowed({ ...event, status: 'PENDING_APPROVAL' }, null, now),
    /not open for registration/,
  );
});
