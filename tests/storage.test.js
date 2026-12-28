import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rapidoOrder, startServer } from './helpers.js';

let server;
before(async () => { server = await startServer(undefined, { REQUIRE_LIVE_DB: 'true', RAPIDO_ENFORCE_API_KEY: 'true' }); });
after(() => server?.stop());

test('without the required database nothing is saved locally', async () => {
  const original = server.read('admin');
  const { status } = await server.request('POST', '/api/auth/login', { body: { email: 'admin@example.com', password: 'admin-pass' } });
  assert.equal(status, 503);
  assert.deepEqual(server.read('admin'), original);
});

test('health hides database details and unknown addresses answer with JSON', async () => {
  const health = await server.request('GET', '/api/health');
  assert.ok(!health.text.includes('127.0.0.1'));
  assert.equal((await server.request('POST', '/api/auth/login', { headers: { 'Content-Type': 'application/json' } })).body.success, false);
});

test('the Rapido key can be enforced', async () => {
  assert.equal((await rapidoOrder(server, 'RD1', 10)).status, 401);
});
