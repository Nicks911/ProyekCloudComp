import functions from '@google-cloud/functions-framework';
import { Firestore } from '@google-cloud/firestore';
import {
  createMailerFromEnv,
  decodePubSubCloudEvent,
  recordDomainEventAudit,
  runScheduledEventJobs,
} from './src/processor.js';

const firestore = new Firestore({
  ...(process.env.GOOGLE_CLOUD_PROJECT ? { projectId: process.env.GOOGLE_CLOUD_PROJECT } : {}),
  ...(process.env.FIRESTORE_DATABASE_ID ? { databaseId: process.env.FIRESTORE_DATABASE_ID } : {}),
  ignoreUndefinedProperties: true,
});

/**
 * Gen2 Cloud Function triggered via Pub/Sub by Cloud Scheduler (or admin manual trigger).
 */
functions.cloudEvent('processScheduledJobs', async (cloudEvent) => {
  const { payload } = decodePubSubCloudEvent(cloudEvent);
  const mailer = createMailerFromEnv(process.env);
  const summary = await runScheduledEventJobs({
    db: firestore,
    mailer,
    reminderWindowHours: Number(process.env.REMINDER_WINDOW_HOURS || 24),
  });
  console.log('Scheduled job processed:', JSON.stringify({ job: payload?.job || 'scheduled', ...summary }));
});

/**
 * Gen2 Cloud Function triggered via Pub/Sub by domain events published from Cloud Run API.
 */
functions.cloudEvent('processDomainEvent', async (cloudEvent) => {
  const { payload, attributes } = decodePubSubCloudEvent(cloudEvent);
  const result = await recordDomainEventAudit({
    db: firestore,
    payload,
    attributes,
  });
  console.log('Domain event audited:', JSON.stringify(result));
});
