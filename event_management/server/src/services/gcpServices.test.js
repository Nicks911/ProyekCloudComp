import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DATA_BACKEND = 'memory';

const { loadRuntimeSecrets } = await import('../config/gcpSecrets.js');
const { publishDomainEvent, publishSchedulerJob } = await import('./pubsub.js');
const { deletePosterObject, savePoster } = await import('./storage.js');
const { getStripe } = await import('./stripe.js');
const { generateEventDescription } = await import('./vertexAi.js');
const { db, resetMemoryDb } = await import('../db/index.js');

test('loadRuntimeSecrets populates missing env vars from Secret Manager client without overwriting existing env', async () => {
  const accessed = [];
  const fakeEnv = {
    USE_SECRET_MANAGER: 'true',
    GOOGLE_CLOUD_PROJECT: 'demo-gcp-project',
    GCP_SECRETS: 'JWT_SECRET=jwt-secret,EXISTING_KEY=existing-secret',
    EXISTING_KEY: 'already-set-by-cloud-run',
  };

  const summary = await loadRuntimeSecrets({
    env: fakeEnv,
    clientFactory: () => ({
      async accessSecretVersion({ name }) {
        accessed.push(name);
        return [{ payload: { data: Buffer.from('super-secret-value\n') } }];
      },
    }),
  });

  assert.equal(summary.enabled, true);
  assert.deepEqual(summary.loadedKeys, ['JWT_SECRET']);
  assert.equal(fakeEnv.JWT_SECRET, 'super-secret-value');
  assert.equal(fakeEnv.EXISTING_KEY, 'already-set-by-cloud-run');
  assert.deepEqual(accessed, ['projects/demo-gcp-project/secrets/jwt-secret/versions/latest']);
});

test('savePoster uploads to GCS when GCS_BUCKET_NAME is set and builds proxy URL', async () => {
  const prevBucket = process.env.GCS_BUCKET_NAME;
  const prevMode = process.env.GCS_PUBLIC_URL_MODE;
  process.env.GCS_BUCKET_NAME = 'campus-events-posters-bucket';
  process.env.GCS_PUBLIC_URL_MODE = 'proxy';

  const savedCalls = [];
  const deletedCalls = [];
  const fakeStorage = {
    bucket(bucketName) {
      return {
        file(objectPath) {
          return {
            async save(buffer, options) {
              savedCalls.push({ bucketName, objectPath, length: buffer.length, options });
            },
            async delete(options) {
              deletedCalls.push({ bucketName, objectPath, options });
            },
          };
        },
      };
    },
  };

  try {
    const result = await savePoster({
      eventId: 'evt-123',
      buffer: Buffer.from('fake-png-bytes'),
      mimeType: 'image/png',
      extension: 'png',
      storage: fakeStorage,
    });

    assert.equal(result.storageBackend, 'gcs');
    assert.match(result.posterObjectPath, /^posters\/evt-123\/[a-f0-9-]+\.png$/);
    assert.match(result.posterUrl, /^\/api\/media\/posters\/evt-123\/[a-f0-9-]+\.png$/);
    assert.equal(savedCalls.length, 1);
    assert.equal(savedCalls[0].bucketName, 'campus-events-posters-bucket');
    assert.equal(savedCalls[0].options.contentType, 'image/png');

    await deletePosterObject(result.posterObjectPath, fakeStorage);
    assert.equal(deletedCalls.length, 1);
    assert.deepEqual(deletedCalls[0].options, { ignoreNotFound: true });
  } finally {
    if (prevBucket === undefined) delete process.env.GCS_BUCKET_NAME;
    else process.env.GCS_BUCKET_NAME = prevBucket;
    if (prevMode === undefined) delete process.env.GCS_PUBLIC_URL_MODE;
    else process.env.GCS_PUBLIC_URL_MODE = prevMode;
  }
});

test('publishDomainEvent and publishSchedulerJob format Pub/Sub messages correctly', async () => {
  const prevEvents = process.env.PUBSUB_TOPIC_EVENTS;
  const prevScheduler = process.env.PUBSUB_TOPIC_SCHEDULER;
  process.env.PUBSUB_TOPIC_EVENTS = 'campus-events-domain-events';
  process.env.PUBSUB_TOPIC_SCHEDULER = 'campus-events-scheduler-jobs';

  const published = [];
  const fakePubSub = {
    topic(name) {
      return {
        async publishMessage(msg) {
          published.push({ topic: name, msg });
          return `msg-${published.length}`;
        },
      };
    },
  };

  try {
    const eventResult = await publishDomainEvent('event.published', { eventId: 'evt-1' }, fakePubSub);
    assert.equal(eventResult.published, true);
    assert.equal(eventResult.messageId, 'msg-1');

    const schedulerResult = await publishSchedulerJob('process_event_lifecycle_and_reminders', { triggeredBy: 'admin-1' }, fakePubSub);
    assert.equal(schedulerResult.published, true);
    assert.equal(schedulerResult.messageId, 'msg-2');

    assert.equal(published[0].topic, 'campus-events-domain-events');
    assert.equal(published[0].msg.attributes.eventType, 'event.published');
    const parsed0 = JSON.parse(published[0].msg.data.toString('utf8'));
    assert.equal(parsed0.eventType, 'event.published');
    assert.equal(parsed0.payload.eventId, 'evt-1');

    assert.equal(published[1].topic, 'campus-events-scheduler-jobs');
    const parsed1 = JSON.parse(published[1].msg.data.toString('utf8'));
    assert.equal(parsed1.job, 'process_event_lifecycle_and_reminders');
  } finally {
    if (prevEvents === undefined) delete process.env.PUBSUB_TOPIC_EVENTS;
    else process.env.PUBSUB_TOPIC_EVENTS = prevEvents;
    if (prevScheduler === undefined) delete process.env.PUBSUB_TOPIC_SCHEDULER;
    else process.env.PUBSUB_TOPIC_SCHEDULER = prevScheduler;
  }
});

test('generateEventDescription calls Vertex AI Interactions API on global endpoint and records audit doc', async () => {
  resetMemoryDb();
  const prevProject = process.env.GOOGLE_CLOUD_PROJECT;
  const prevLocation = process.env.VERTEX_AI_LOCATION;
  const prevModel = process.env.VERTEX_AI_MODEL;
  process.env.GOOGLE_CLOUD_PROJECT = 'demo-gcp-project';
  process.env.VERTEX_AI_LOCATION = 'global';
  process.env.VERTEX_AI_MODEL = 'gemini-4-hydrogen';

  const calls = [];
  try {
    const result = await generateEventDescription(
      {
        title: 'Kubernetes & Cloud Run Day',
        category: 'Technology',
        location: 'Engineering Auditorium',
        targetAudience: 'CS undergraduates',
        highlights: 'Live deployment demo and Q&A',
        tone: 'engaging',
        language: 'en',
      },
      {
        organizerId: 'org-1',
        clientFactory: () => ({
          interactions: {
            async create(params) {
              calls.push(params);
              return {
                output_text: 'Discover serverless container workflows with live Cloud Run demonstrations tailored for CS undergraduates.',
              };
            },
          },
        }),
      },
    );

    assert.equal(result.model, 'gemini-4-hydrogen');
    assert.equal(result.location, 'global');
    assert.equal(result.provider, 'vertex-ai');
    assert.match(result.description, /Cloud Run/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].model, 'gemini-4-hydrogen');
    assert.equal(calls[0].store, false);

    const audits = await db.collection('aiGenerations').where('organizerId', '==', 'org-1').get();
    assert.equal(audits.size, 1);
  } finally {
    if (prevProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
    else process.env.GOOGLE_CLOUD_PROJECT = prevProject;
    if (prevLocation === undefined) delete process.env.VERTEX_AI_LOCATION;
    else process.env.VERTEX_AI_LOCATION = prevLocation;
    if (prevModel === undefined) delete process.env.VERTEX_AI_MODEL;
    else process.env.VERTEX_AI_MODEL = prevModel;
  }
});

test('generateEventDescription uses mock mode when VERTEX_AI_MOCK=true even if GOOGLE_CLOUD_PROJECT is set for emulator', async () => {
  resetMemoryDb();
  const prevProject = process.env.GOOGLE_CLOUD_PROJECT;
  const prevMock = process.env.VERTEX_AI_MOCK;
  process.env.GOOGLE_CLOUD_PROJECT = 'demo-campus-events';
  process.env.VERTEX_AI_MOCK = 'true';

  try {
    const result = await generateEventDescription({
      title: 'Emulator Dev Night',
      category: 'Technology',
      location: 'Lab 1',
    });
    assert.equal(result.provider, 'vertex-ai-mock');
    assert.match(result.description, /Emulator Dev Night/);
  } finally {
    if (prevProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
    else process.env.GOOGLE_CLOUD_PROJECT = prevProject;
    if (prevMock === undefined) delete process.env.VERTEX_AI_MOCK;
    else process.env.VERTEX_AI_MOCK = prevMock;
  }
});

test('generateEventDescription falls back to models.generateContent if interactions.create fails or returns empty', async () => {
  resetMemoryDb();
  const prevProject = process.env.GOOGLE_CLOUD_PROJECT;
  const prevLocation = process.env.VERTEX_AI_LOCATION;
  const prevMock = process.env.VERTEX_AI_MOCK;
  process.env.GOOGLE_CLOUD_PROJECT = 'demo-gcp-project';
  process.env.VERTEX_AI_LOCATION = 'global';
  process.env.VERTEX_AI_MOCK = 'false';

  try {
    const result = await generateEventDescription(
      { title: 'AI Cloud Summit' },
      {
        clientFactory: () => ({
          interactions: {
            async create() {
              const err = new Error('Preview interactions unavailable');
              err.status = 502;
              throw err;
            },
          },
          models: {
            async generateContent() {
              return { text: 'Join AI Cloud Summit to explore serverless Gemini workflows on Google Cloud.' };
            },
          },
        }),
      },
    );
    assert.match(result.description, /AI Cloud Summit/);
  } finally {
    if (prevProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
    else process.env.GOOGLE_CLOUD_PROJECT = prevProject;
    if (prevLocation === undefined) delete process.env.VERTEX_AI_LOCATION;
    else process.env.VERTEX_AI_LOCATION = prevLocation;
    if (prevMock === undefined) delete process.env.VERTEX_AI_MOCK;
    else process.env.VERTEX_AI_MOCK = prevMock;
  }
});

test('generateEventDescription falls back to gemini-3.5-flash-lite when primary model returns 429', async () => {
  resetMemoryDb();
  const prevProject = process.env.GOOGLE_CLOUD_PROJECT;
  const prevLocation = process.env.VERTEX_AI_LOCATION;
  const prevModel = process.env.VERTEX_AI_MODEL;
  const prevMock = process.env.VERTEX_AI_MOCK;
  process.env.GOOGLE_CLOUD_PROJECT = 'demo-gcp-project';
  process.env.VERTEX_AI_LOCATION = 'global';
  process.env.VERTEX_AI_MODEL = 'gemini-4-hydrogen';
  process.env.VERTEX_AI_MOCK = 'false';

  const attemptedModels = [];
  try {
    const result = await generateEventDescription(
      { title: 'Cloud Native Workshop' },
      {
        clientFactory: () => ({
          interactions: {
            async create({ model }) {
              attemptedModels.push(model);
              if (model === 'gemini-4-hydrogen') {
                const err = new Error('Resource exhausted');
                err.status = 429;
                throw err;
              }
              return { output_text: 'Hands-on workshop generated via fallback model.' };
            },
          },
          models: {
            async generateContent({ model }) {
              attemptedModels.push(model);
              return { text: 'Fallback content' };
            },
          },
        }),
      },
    );

    assert.equal(result.model, 'gemini-3.5-flash-lite');
    assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
    assert.match(result.description, /fallback model/);
  } finally {
    if (prevProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
    else process.env.GOOGLE_CLOUD_PROJECT = prevProject;
    if (prevLocation === undefined) delete process.env.VERTEX_AI_LOCATION;
    else process.env.VERTEX_AI_LOCATION = prevLocation;
    if (prevModel === undefined) delete process.env.VERTEX_AI_MODEL;
    else process.env.VERTEX_AI_MODEL = prevModel;
    if (prevMock === undefined) delete process.env.VERTEX_AI_MOCK;
    else process.env.VERTEX_AI_MOCK = prevMock;
  }
});

test('getStripe throws exposed 503 when STRIPE_SECRET_KEY is not configured with sk_test_', () => {
  const prevKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = '';
  try {
    assert.throws(
      () => getStripe(),
      (err) => err.status === 503 && err.expose === true && /Stripe test mode is not configured/.test(err.message),
    );
  } finally {
    if (prevKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevKey;
  }
});
