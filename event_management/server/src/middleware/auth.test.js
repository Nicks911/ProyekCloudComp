import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createAuthToken, requireRole } from './auth.js';

process.env.JWT_SECRET = 'test-secret';

test('createAuthToken signs the user id and role', () => {
  const token = createAuthToken({ id: 'user-123', role: 'STUDENT' });
  const payload = jwt.verify(token, process.env.JWT_SECRET);

  assert.equal(payload.sub, 'user-123');
  assert.equal(payload.role, 'STUDENT');
});

test('requireRole rejects a user without the required role', () => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  let nextCalled = false;

  requireRole('ADMIN')(
    { user: { role: 'STUDENT' } },
    response,
    () => { nextCalled = true; },
  );

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, { error: 'Insufficient permissions' });
  assert.equal(nextCalled, false);
});

test('requireRole allows an authorized user', () => {
  let nextCalled = false;

  requireRole('ORGANIZER', 'ADMIN')(
    { user: { role: 'ORGANIZER' } },
    {},
    () => { nextCalled = true; },
  );

  assert.equal(nextCalled, true);
});
