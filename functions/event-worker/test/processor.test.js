import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryFirestore } from '../../../event_management/server/src/db/memoryStore.js';
import {
  decodePubSubCloudEvent,
  recordDomainEventAudit,
  runScheduledEventJobs,
} from '../src/processor.js';

test('decodePubSubCloudEvent parses base64 JSON message and attributes', () => {
  const raw = { job: 'process_event_lifecycle_and_reminders' };
  const cloudEvent = {
    data: {
      message: {
        data: Buffer.from(JSON.stringify(raw), 'utf8').toString('base64'),
        attributes: { source: 'cloud-scheduler' },
      },
    },
  };

  const decoded = decodePubSubCloudEvent(cloudEvent);
  assert.deepEqual(decoded.payload, raw);
  assert.deepEqual(decoded.attributes, { source: 'cloud-scheduler' });
});

test('runScheduledEventJobs marks expired events COMPLETED and creates idempotent 24h reminders', async () => {
  const db = new MemoryFirestore();
  const now = new Date('2026-12-10T10:00:00Z');

  // 1. Expired published event -> should transition to COMPLETED
  await db.collection('events').doc('evt-past').set({
    title: 'Past Event',
    location: 'Hall A',
    status: 'PUBLISHED',
    startDate: new Date('2026-12-09T09:00:00Z'),
    endDate: new Date('2026-12-09T12:00:00Z'),
    reminderSentAt: null,
  });

  // 2. Upcoming event within 24h -> should remind active student only
  await db.collection('events').doc('evt-soon').set({
    title: 'Cloud Security Talk',
    location: 'Auditorium',
    status: 'PUBLISHED',
    startDate: new Date('2026-12-11T08:00:00Z'),
    endDate: new Date('2026-12-11T10:00:00Z'),
    reminderSentAt: null,
  });

  // 3. Far future event (>24h) -> untouched
  await db.collection('events').doc('evt-later').set({
    title: 'Future Summit',
    location: 'Hall B',
    status: 'PUBLISHED',
    startDate: new Date('2026-12-15T08:00:00Z'),
    endDate: new Date('2026-12-15T10:00:00Z'),
    reminderSentAt: null,
  });

  await db.collection('registrations').doc('evt-soon_stu-1').set({
    eventId: 'evt-soon',
    studentId: 'stu-1',
    registrationStatus: 'ACTIVE',
  });
  await db.collection('registrations').doc('evt-soon_stu-2').set({
    eventId: 'evt-soon',
    studentId: 'stu-2',
    registrationStatus: 'CANCELLED',
  });

  const firstRun = await runScheduledEventJobs({ db, now });
  assert.deepEqual(firstRun, {
    completedEventsCount: 1,
    remindedEventsCount: 1,
    notificationsCreated: 1,
  });

  const pastSnap = await db.collection('events').doc('evt-past').get();
  assert.equal(pastSnap.data().status, 'COMPLETED');

  const notifSnap = await db.collection('notifications').doc('reminder_evt-soon_stu-1').get();
  assert.equal(notifSnap.exists, true);
  assert.equal(notifSnap.data().type, 'REMINDER');

  const cancelledNotif = await db.collection('notifications').doc('reminder_evt-soon_stu-2').get();
  assert.equal(cancelledNotif.exists, false);

  // Running a second time is idempotent
  const secondRun = await runScheduledEventJobs({ db, now });
  assert.deepEqual(secondRun, {
    completedEventsCount: 0,
    remindedEventsCount: 0,
    notificationsCreated: 0,
  });
});

test('recordDomainEventAudit writes audit log entry to Firestore', async () => {
  const db = new MemoryFirestore();
  const result = await recordDomainEventAudit({
    db,
    payload: { eventType: 'event.published', payload: { eventId: 'evt-1' }, publishedAt: '2026-12-10T00:00:00Z' },
    attributes: { eventType: 'event.published', source: 'campus-events-api' },
  });

  assert.equal(result.eventType, 'event.published');
  const logs = await db.collection('auditLogs').get();
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].data().eventType, 'event.published');
});
