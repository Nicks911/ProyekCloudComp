import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import app from './app.js';

test('health endpoint responds without a database connection', async () => {
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', service: 'campus-events-api' });
  } finally {
    server.close();
    await once(server, 'close');
  }
});
