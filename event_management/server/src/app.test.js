import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.DATA_BACKEND = 'memory';
process.env.JWT_SECRET = 'test-secret-key-for-campus-events';

const { default: app } = await import('./app.js');
const { db, resetMemoryDb } = await import('./db/index.js');
const { UserModel } = await import('./models/UserModel.js');

async function startTestServer() {
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      server.close();
      await once(server, 'close');
    },
  };
}

function extractCookie(response) {
  const setCookie = response.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

test('health and readiness endpoints respond cleanly in memory/firestore mode', async () => {
  resetMemoryDb();
  const server = await startTestServer();

  try {
    const health = await fetch(`${server.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok', service: 'campus-events-api' });

    const ready = await fetch(`${server.baseUrl}/api/ready`);
    assert.equal(ready.status, 200);
    const readyBody = await ready.json();
    assert.equal(readyBody.status, 'ready');
    assert.equal(readyBody.integrations.database, 'memory');
    assert.equal(readyBody.integrations.storage, 'local');
  } finally {
    await server.close();
  }
});

test('end-to-end event lifecycle on Firestore store (auth, approval, registration, capacity, QR check-in, feedback, certificate)', async () => {
  resetMemoryDb();
  const server = await startTestServer();

  try {
    const adminPasswordHash = await bcrypt.hash('adminpass123', 10);
    await UserModel.create({
      name: 'Campus Admin',
      email: 'admin@campus.edu',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    });

    // 1. Register organizer candidate (starts as STUDENT) & student
    const orgReg = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Org Lead', email: 'org@campus.edu', password: 'password123' }),
    });
    assert.equal(orgReg.status, 201);
    const orgCookie = extractCookie(orgReg);

    const studentReg = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Student One',
        email: 'student@campus.edu',
        password: 'password123',
        studentId: 'STU-001',
      }),
    });
    assert.equal(studentReg.status, 201);
    const studentCookie = extractCookie(studentReg);

    // Duplicate email rejected
    const dupReg = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dup', email: 'student@campus.edu', password: 'password123' }),
    });
    assert.equal(dupReg.status, 409);

    // 2. Organizer applies and Admin logs in + approves
    const appRes = await fetch(`${server.baseUrl}/api/auth/organizer-application`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({ organizationName: 'Cloud Club', description: 'GCP student group' }),
    });
    assert.equal(appRes.status, 201);
    const orgUserId = (await appRes.json()).data.userId;

    const adminLogin = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@campus.edu', password: 'adminpass123' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractCookie(adminLogin);

    const approveOrg = await fetch(`${server.baseUrl}/api/admin/organizers/${orgUserId}/approve`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie },
    });
    assert.equal(approveOrg.status, 200);

    // 3. Organizer creates event & tests Vertex AI mock endpoint, then submits
    process.env.VERTEX_AI_MOCK = 'true';
    const aiRes = await fetch(`${server.baseUrl}/api/events/generate-description`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({
        title: 'Cloud Run Bootcamp',
        category: 'Technology',
        location: 'Auditorium A',
        tone: 'engaging',
        language: 'en',
      }),
    });
    assert.equal(aiRes.status, 200);
    const aiPayload = (await aiRes.json()).data;
    assert.match(aiPayload.description, /Cloud Run Bootcamp/);

    const studentAiForbidden = await fetch(`${server.baseUrl}/api/events/generate-description`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: studentCookie },
      body: JSON.stringify({ title: 'Test Event' }),
    });
    assert.equal(studentAiForbidden.status, 403);

    const now = Date.now();
    const createEventRes = await fetch(`${server.baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({
        title: 'Cloud Run Bootcamp',
        description: aiPayload.description,
        category: 'Technology',
        location: 'Auditorium A',
        startDate: new Date(now + 20 * 60 * 1000).toISOString(),
        endDate: new Date(now + 80 * 60 * 1000).toISOString(),
        registrationDeadline: new Date(now + 10 * 60 * 1000).toISOString(),
        capacity: 1,
        price: 0,
      }),
    });
    assert.equal(createEventRes.status, 201);
    const createdEvent = (await createEventRes.json()).data;

    const submitEventRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/submit`, {
      method: 'POST',
      headers: { Cookie: orgCookie },
    });
    assert.equal(submitEventRes.status, 200);

    const approveEventRes = await fetch(`${server.baseUrl}/api/admin/events/${createdEvent.id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({}),
    });
    assert.equal(approveEventRes.status, 200);

    // 4. Published listing includes event; student registers
    const listRes = await fetch(`${server.baseUrl}/api/events`);
    assert.equal(listRes.status, 200);
    const publishedList = (await listRes.json()).data;
    assert.equal(publishedList.length, 1);

    const regEventRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/register`, {
      method: 'POST',
      headers: { Cookie: studentCookie },
    });
    assert.equal(regEventRes.status, 201);

    // Second student blocked by capacity=1
    const student2Res = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Student Two', email: 'student2@campus.edu', password: 'password123' }),
    });
    const student2Cookie = extractCookie(student2Res);
    const fullRegRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/register`, {
      method: 'POST',
      headers: { Cookie: student2Cookie },
    });
    assert.equal(fullRegRes.status, 409);

    // 5. Move startDate slightly into the past so check-in window is open, then QR token + check-in
    await db.collection('events').doc(createdEvent.id).update({
      startDate: new Date(now - 5 * 60 * 1000),
    });
    const qrRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/attendance-token`, {
      headers: { Cookie: studentCookie },
    });
    assert.equal(qrRes.status, 200);
    const { token } = (await qrRes.json()).data;

    const checkInRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({ token }),
    });
    assert.equal(checkInRes.status, 201);

    // Duplicate check-in rejected
    const dupCheckInRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({ token }),
    });
    assert.equal(dupCheckInRes.status, 409);

    // 6. Move endDate into the past to test certificate issuance, verification, and feedback
    await db.collection('events').doc(createdEvent.id).update({
      endDate: new Date(now - 1000),
    });

    const issueCertRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/certificates`, {
      method: 'POST',
      headers: { Cookie: orgCookie },
    });
    assert.equal(issueCertRes.status, 200);
    const issuedCerts = (await issueCertRes.json()).data;
    assert.equal(issuedCerts.length, 1);

    const verifyRes = await fetch(`${server.baseUrl}/api/certificates/verify/${issuedCerts[0].verificationCode}`);
    assert.equal(verifyRes.status, 200);
    assert.equal((await verifyRes.json()).data.verified, true);

    const feedbackRes = await fetch(`${server.baseUrl}/api/events/${createdEvent.id}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: studentCookie },
      body: JSON.stringify({ rating: 5, comment: 'Awesome GCP workshop!' }),
    });
    assert.equal(feedbackRes.status, 201);

    // 7. Admin analytics reflect counts
    const analyticsRes = await fetch(`${server.baseUrl}/api/admin/analytics`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(analyticsRes.status, 200);
    const analytics = (await analyticsRes.json()).data;
    assert.equal(analytics.users, 4);
    assert.equal(analytics.events, 1);
    assert.equal(analytics.activeRegistrations, 1);
    assert.equal(analytics.attendances, 1);

    // 8. Paid event direct payment approval & refund on cancellation (no Stripe)
    const paidEventRes = await fetch(`${server.baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: orgCookie },
      body: JSON.stringify({
        title: 'Paid Cloud Workshop',
        description: 'Advanced hands-on Google Cloud session with lunch included.',
        category: 'Technology',
        location: 'Room 101',
        startDate: new Date(now + 40 * 60 * 1000).toISOString(),
        endDate: new Date(now + 100 * 60 * 1000).toISOString(),
        registrationDeadline: new Date(now + 30 * 60 * 1000).toISOString(),
        capacity: 10,
        price: 100,
      }),
    });
    assert.equal(paidEventRes.status, 201);
    const paidEvent = (await paidEventRes.json()).data;

    await fetch(`${server.baseUrl}/api/events/${paidEvent.id}/submit`, {
      method: 'POST',
      headers: { Cookie: orgCookie },
    });
    await fetch(`${server.baseUrl}/api/admin/events/${paidEvent.id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({}),
    });

    const paidRegRes = await fetch(`${server.baseUrl}/api/events/${paidEvent.id}/register`, {
      method: 'POST',
      headers: { Cookie: studentCookie },
    });
    assert.equal(paidRegRes.status, 201);
    const paidReg = (await paidRegRes.json()).data;
    assert.equal(paidReg.paymentStatus, 'PENDING');

    const payRes = await fetch(`${server.baseUrl}/api/registrations/${paidReg.id}/payment`, {
      method: 'POST',
      headers: { Cookie: studentCookie },
    });
    assert.equal(payRes.status, 200);
    const paymentData = (await payRes.json()).data;
    assert.equal(paymentData.status, 'PAID');
    assert.equal(paymentData.amount, 100);

    const paidAnalyticsRes = await fetch(`${server.baseUrl}/api/admin/analytics`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal((await paidAnalyticsRes.json()).data.paidRevenue, 100);

    const cancelPaidRes = await fetch(`${server.baseUrl}/api/events/${paidEvent.id}/register`, {
      method: 'DELETE',
      headers: { Cookie: studentCookie },
    });
    assert.equal(cancelPaidRes.status, 200);
    assert.equal((await cancelPaidRes.json()).data.paymentStatus, 'REFUNDED');
  } finally {
    await server.close();
  }
});
