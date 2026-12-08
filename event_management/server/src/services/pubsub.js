import { PubSub } from '@google-cloud/pubsub';

let pubsubClient;

function getPubSubClient() {
  if (!pubsubClient) {
    pubsubClient = new PubSub(
      process.env.GOOGLE_CLOUD_PROJECT ? { projectId: process.env.GOOGLE_CLOUD_PROJECT } : {},
    );
  }
  return pubsubClient;
}

export function getPubSubMode() {
  if (process.env.PUBSUB_TOPIC_EVENTS || process.env.PUBSUB_TOPIC_SCHEDULER) {
    return process.env.PUBSUB_EMULATOR_HOST ? 'pubsub-emulator' : 'pubsub';
  }
  return 'disabled';
}

export async function publishTopicMessage(topicName, payload, attributes = {}, client = null) {
  if (!topicName) {
    return { published: false, reason: 'Topic not configured' };
  }
  const pubsub = client || getPubSubClient();
  const data = Buffer.from(JSON.stringify({
    ...payload,
    publishedAt: new Date().toISOString(),
  }));
  const messageId = await pubsub.topic(topicName).publishMessage({
    data,
    attributes: Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [key, String(value)]),
    ),
  });
  return { published: true, messageId, topicName };
}

export async function publishDomainEvent(eventType, payload = {}, client = null) {
  const topicName = (process.env.PUBSUB_TOPIC_EVENTS || '').trim();
  if (!topicName) return { published: false };
  try {
    return await publishTopicMessage(
      topicName,
      { eventType, payload },
      { eventType, source: 'campus-events-api' },
      client,
    );
  } catch (error) {
    console.error(`Pub/Sub domain event publish failed (${eventType}):`, error);
    return { published: false, error: error.message };
  }
}

export async function publishSchedulerJob(jobName, payload = {}, client = null) {
  const topicName = (process.env.PUBSUB_TOPIC_SCHEDULER || '').trim();
  if (!topicName) {
    return { published: false, reason: 'PUBSUB_TOPIC_SCHEDULER is not configured' };
  }
  return publishTopicMessage(
    topicName,
    { job: jobName, ...payload },
    { job: jobName, source: 'campus-events-api' },
    client,
  );
}
