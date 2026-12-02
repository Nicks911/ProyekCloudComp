import { httpError } from './httpError.js';

export function assertRegistrationAllowed(event, existingRegistration, now = new Date()) {
  if (event.status !== 'PUBLISHED') throw httpError(409, 'This event is not open for registration');
  if (new Date(event.registrationDeadline) <= now) {
    throw httpError(409, 'The registration deadline has passed');
  }
  if (existingRegistration?.registrationStatus === 'ACTIVE') {
    throw httpError(409, 'You are already registered for this event');
  }
  if (event.activeRegistrationCount >= event.capacity) {
    throw httpError(409, 'This event has reached capacity');
  }
}
