import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminApi, leaseBody, startServer } from './helpers.js';

let server;
let admin;
let ravi;
let asha;

before(async () => {
  server = await startServer(data => { data.drivers.drivers[2].pin = '4321'; });
  admin = await adminApi(server);
});
after(() => server?.stop());

const drive = (token, method, url, body) => server.request(method, url, { token, body });

test('admin pages need a session', async () => {
  for (const url of ['/api/drivers', '/api/trips', '/api/rentals/invoices', '/api/finance/receivables', '/api/v1/fleet/integration-status', '/API/Drivers']) {
    const { status, body } = await server.request('GET', url);
    assert.equal(status, 401, url);
    assert.equal(body.code, 'SESSION_REQUIRED');
  }
  assert.equal((await server.request('GET', '/api/drivers', { token: 'made-up' })).status, 401);
});

test('admin sign-in stores hashes only and /me returns no secrets', async () => {
  const stored = server.read('admin');
  assert.match(stored.admin.password, /^scrypt\$/);
  assert.ok(!JSON.stringify(stored).includes(admin.token));
  const me = await admin.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.ok(!/password|session/i.test(JSON.stringify(me.body)));
  assert.equal((await server.request('POST', '/api/auth/login', { body: { email: { $ne: 1 }, password: 1 } })).status, 400);
});

test('a listed driver sets a password once; older PINs still work', async () => {
  const register = (identifier, password, extra = {}) => server.request('POST', '/api/auth/driver/register', { body: { identifier, password, ...extra } });
  const login = body => server.request('POST', '/api/auth/driver/login', { body });
  const check = identifier => server.request('POST', '/api/auth/driver/check-email', { body: { identifier } });

  assert.equal((await check('stranger@example.com')).status, 404);
  assert.equal((await register('stranger@example.com', 'secret-1')).status, 404);
  const found = await check('DRV-1@example.com');
  assert.equal(found.body.alreadyActivated, false);
  assert.deepEqual(found.body.driver, { name: 'Ravi' });
  assert.equal((await login({ identifier: 'drv-1@example.com', password: 'x' })).body.needsRegistration, true);
  assert.equal((await register('drv-1@example.com', '12345')).status, 400);

  const created = await register('drv-1@example.com', 'ravi-pass');
  assert.equal(created.status, 200, created.text);
  ravi = created.body.token;
  assert.equal((await check('drv-1@example.com')).body.alreadyActivated, true);
  assert.equal((await register('drv-1@example.com', 'other-pass', { allowReset: true })).status, 409);
  asha = (await register('drv-2@example.com', 'asha-pass')).body.token;

  assert.equal((await login({ identifier: 'drv-1@example.com', password: 'wrong' })).status, 401);
  assert.equal((await login({ identifier: '9000000001', password: 'ravi-pass' })).status, 200);
  assert.equal((await login({ identifier: 'drv-1@example.com', otp: '123456', loginType: 'otp' })).status, 401);
  assert.equal((await login({ identifier: '9000000003', password: '4321' })).status, 200);
  const imran = server.read('drivers').drivers[2];
  assert.match(imran.password, /^scrypt\$/);
  assert.equal(imran.pin, undefined);
  assert.equal((await login({ identifier: '9000000003', password: '4321' })).status, 200);
});

test('a driver only reaches their own records', async () => {
  const lease = await admin.post('/api/rentals/leases', leaseBody());
  assert.equal(lease.status, 201, lease.text);
  const invoice = server.read('invoices').invoices.find(i => i.source !== 'escrow-deposit');
  assert.ok(invoice);

  for (const [method, url] of [['GET', '/api/drivers'], ['GET', '/api/fleet'], ['POST', '/api/drivers/drv-1/wallet/topup'], ['GET', '/api/drivers/drv-2/documents'], ['GET', '/api/escalations/ESC-1'], ['DELETE', '/api/drivers/drv-2']]) {
    assert.equal((await drive(ravi, method, url, method === 'POST' ? { amount: 1 } : undefined)).status, 403, `${method} ${url}`);
  }
  const mine = await drive(ravi, 'GET', '/api/rentals/invoices');
  assert.ok(mine.body.data.invoices.length > 0);
  const hers = await drive(asha, 'GET', '/api/rentals/invoices?driverId=drv-1&driverPhone=9000000001');
  assert.equal(hers.status, 200);
  assert.equal(hers.body.data.invoices.length, 0);
  assert.equal((await drive(asha, 'POST', `/api/rentals/invoices/${invoice.id}/pay-wallet`, {})).status, 403);
  assert.equal((await drive(asha, 'POST', '/api/rentals/leaves', { leaseId: lease.body.data.id, startDate: lease.body.data.startDate })).status, 403);
  const profile = await drive(ravi, 'GET', '/api/auth/driver/me');
  assert.equal(profile.body.user.id, 'drv-1');
  assert.ok(!/scrypt|tokenHash/.test(profile.text));
});

test('admin responses contain no driver secrets', async () => {
  for (const url of ['/api/drivers', '/api/drivers/drv-1', '/api/drivers/wallet-health', '/api/fleet', '/api/rentals/leases']) {
    const { status, text } = await admin.get(url);
    assert.equal(status, 200, url);
    assert.ok(!/scrypt\$|tokenHash/.test(text), url);
  }
});

test('signing out ends that session only', async () => {
  const second = (await server.request('POST', '/api/auth/driver/login', { body: { identifier: '9000000001', password: 'ravi-pass' } })).body.token;
  assert.equal((await drive(second, 'POST', '/api/auth/logout')).status, 200);
  assert.equal((await drive(second, 'GET', '/api/auth/driver/me')).status, 401);
  assert.equal((await drive(ravi, 'GET', '/api/auth/driver/me')).status, 200);
});

test('only the office can reset a password, and that ends older sessions', async () => {
  assert.equal((await drive(ravi, 'POST', '/api/drivers/drv-2/reset-login')).status, 403);
  assert.equal((await admin.post('/api/drivers/drv-2/reset-login')).status, 200);
  assert.equal((await drive(asha, 'GET', '/api/auth/driver/me')).status, 401);
  assert.equal((await server.request('POST', '/api/auth/driver/register', { body: { identifier: 'drv-2@example.com', password: 'asha-new' } })).status, 200);
});

test('a driver can top up only their own wallet via UPI / Razorpay demo', async () => {
  assert.equal((await server.request('POST', '/api/drivers/drv-1/wallet/topup-razorpay-demo', { body: { amount: 500 } })).status, 401);
  assert.equal((await drive(ravi, 'POST', '/api/drivers/drv-2/wallet/topup-razorpay-demo', { amount: 500, paymentMode: 'UPI' })).status, 403);
  assert.equal((await drive(ravi, 'POST', '/api/drivers/drv-1/wallet/topup-razorpay-demo', { amount: 0, paymentMode: 'UPI' })).status, 400);
  assert.equal((await drive(ravi, 'POST', '/api/drivers/drv-1/wallet/topup-razorpay-demo', { amount: 200000, paymentMode: 'UPI' })).status, 400);

  const invBefore = (await drive(ravi, 'GET', '/api/rentals/invoices')).body.data.invoices[0];
  const dueBefore = Number(invBefore?.balanceDue || 0);
  const topupAmt = dueBefore + 750;

  const res = await drive(ravi, 'POST', '/api/drivers/drv-1/wallet/topup-razorpay-demo', {
    amount: topupAmt,
    paymentMode: 'UPI',
    upiId: 'ravi@okaxis'
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.success, true);
  assert.equal(res.body.gateway, 'razorpay-demo');
  assert.equal(res.body.paymentMode, 'UPI');
  assert.match(res.body.paymentRef, /^pay_RZP_DEMO_/);
  assert.ok(res.body.data.wallet.recentTransactions.some(tx => tx.type === 'Wallet Top-up (UPI / Razorpay)' && tx.method.includes('ravi@okaxis')));

  const invAfter = (await drive(ravi, 'GET', '/api/rentals/invoices')).body.data.invoices.find(i => i.id === invBefore.id);
  assert.equal(invAfter.status, 'Paid');
  assert.equal(Number(invAfter.balanceDue), 0);
});

test('repeated wrong passwords are blocked', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await server.request('POST', '/api/auth/driver/login', { body: { identifier: 'drv-3@example.com', password: '0001' } });
  assert.equal(last.status, 429);
});
