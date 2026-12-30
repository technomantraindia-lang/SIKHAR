import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminApi, ist, leaseBody, rapidoOrder, startServer } from './helpers.js';

let server;
let admin;
const driverOf = id => server.read('drivers').drivers.find(d => d.id === id);
const invoicesOf = phone => server.read('invoices').invoices.filter(i => String(i.driverPhone || i.customerPhone).slice(-10) === phone);

before(async () => {
  server = await startServer();
  admin = await adminApi(server);
});
after(() => server?.stop());

test('a fixed lease bills the wallet once per day', async () => {
  const { status, text } = await admin.post('/api/rentals/leases', leaseBody());
  assert.equal(status, 201, text);
  await admin.get('/api/rentals/invoices');
  await admin.get('/api/rentals/leases');
  const rent = invoicesOf('9000000001').filter(i => i.source !== 'escrow-deposit');
  assert.equal(rent.length, 1);
  assert.equal(rent[0].totalAmount, 1050);
  assert.equal(rent[0].status, 'Paid');
  assert.equal(driverOf('drv-1').wallet.spendableBalance, 3950);
  assert.equal(driverOf('drv-1').vehicle.registration, 'DL01AA0001');
});

test('the same vehicle or driver cannot be leased twice', async () => {
  assert.equal((await admin.post('/api/rentals/leases', leaseBody({ customerName: 'Imran', customerPhone: '9000000003', driverId: 'drv-3', driverName: 'Imran', driverPhone: '9000000003' }))).status, 409);
  assert.equal((await admin.post('/api/rentals/leases', leaseBody({ vehicleRegistration: 'DL01AA0003' }))).status, 409);
});

test('approved leave refunds the rent once', async () => {
  const lease = server.read('leases').leases[0];
  const first = await admin.post('/api/rentals/leaves', { leaseId: lease.id, startDate: ist(), source: 'admin' });
  assert.equal(first.status, 201, first.text);
  assert.equal(driverOf('drv-1').wallet.spendableBalance, 5000);
  assert.equal((await admin.post('/api/rentals/leaves', { leaseId: lease.id, startDate: ist(), source: 'admin' })).status, 409);
  await admin.get('/api/rentals/invoices');
  assert.equal(driverOf('drv-1').wallet.spendableBalance, 5000);
});

test('a Rapido day follows its trips up and down the slabs', async () => {
  const lease = await admin.post('/api/rentals/leases', leaseBody({
    customerName: 'Asha', customerPhone: '9000000002', driverId: 'drv-2', driverName: 'Asha', driverPhone: '9000000002',
    vehicleRegistration: 'DL01AA0002', dealType: 'Revenue Share', rateAmount: 0, baseRateAmount: undefined, securityDeposit: 0
  }));
  assert.equal(lease.status, 201, lease.text);
  const today = async () => {
    await admin.get('/api/rentals/invoices');
    const list = invoicesOf('9000000002').filter(i => i.source === 'rapido-sharing');
    assert.equal(list.length, 1);
    return list[0];
  };

  assert.equal((await rapidoOrder(server, 'RD1', 1000)).status, 200);
  assert.equal((await today()).totalAmount, 800);
  assert.equal(driverOf('drv-2').wallet.outstandingDues, 800);

  await rapidoOrder(server, 'RD2', 1499);
  let invoice = await today();
  assert.equal(invoice.totalAmount, 1999.2);
  assert.equal(invoice.balanceDue, 1999.2);
  assert.equal(driverOf('drv-2').wallet.outstandingDues, 1999.2);

  const topup = await admin.post('/api/drivers/drv-2/wallet/topup', { amount: 2000, method: 'UPI' });
  assert.equal(topup.status, 200, topup.text);
  invoice = await today();
  assert.equal(invoice.status, 'Paid');
  assert.equal(driverOf('drv-2').wallet.spendableBalance, 0.8);
  assert.equal(driverOf('drv-2').wallet.outstandingDues, 0);

  // 2500 a day costs 75% instead of 80%, so the day becomes cheaper and the difference goes back.
  await rapidoOrder(server, 'RD3', 1);
  invoice = await today();
  assert.equal(invoice.totalAmount, 1875);
  assert.equal(invoice.amountPaid, 1875);
  assert.equal(invoice.status, 'Paid');
  assert.equal(driverOf('drv-2').wallet.spendableBalance, 125);
});

test("another driver's trips in the same vehicle are not billed to the leaseholder", async () => {
  await rapidoOrder(server, 'RD4', 500, { phone: '9000000003' });
  await admin.get('/api/rentals/invoices');
  assert.equal(invoicesOf('9000000002').find(i => i.source === 'rapido-sharing').totalAmount, 1875);
});

test('Rapido trips without a revenue-share lease are not billed', async () => {
  const rows = (await admin.get(`/api/rentals/rapido-sharing?date=${ist()}`)).body.data.drivers;
  const rowOf = phone => rows.find(r => String(r.driverPhone).slice(-10) === phone);
  assert.equal(rowOf('9000000003').billable, false);
  assert.equal(rowOf('9000000002').billable, true);

  const bill = (phone, name, date, extra) => admin.post('/api/rentals/rapido-sharing/generate-invoice', {
    date, driverName: name, driverPhone: phone, grossEarnings: 500, tripCount: 1, ...extra
  });
  const wallet = driverOf('drv-3').wallet;
  assert.equal((await bill('9000000003', 'Imran', ist())).status, 409);
  // Neither another driver's lease nor a date before the own lease is enough.
  assert.equal((await bill('9000000003', 'Imran', ist(), { leaseId: rowOf('9000000002').leaseId })).status, 409);
  assert.equal((await bill('9000000002', 'Asha', ist(-1))).status, 409);
  assert.equal(invoicesOf('9000000003').length, 0);
  assert.deepEqual(driverOf('drv-3').wallet, wallet);
  assert.equal((await bill('9000000002', 'Asha', ist())).body.alreadyExists, true);
});

test('partial, late and staging webhooks keep a finished trip intact', async () => {
  await server.request('PUT', '/api/v1/fleet/on_order_status/RD1', { body: { status: 'started' } });
  const trip = server.read('trips').trips.find(t => t.id === 'RD1');
  assert.equal(trip.status, 'dropped');
  assert.equal(trip.tripFare, 1000);
  assert.equal(trip.driverPhone, '9000000002');
  const before = server.read('trips').trips.length;
  await server.request('PUT', '/staging/api/v1/fleet/on_order_status', { body: { orderId: 'ST1', phone: '9000000002', status: 'dropped', tripFare: 900 } });
  assert.equal(server.read('trips').trips.length, before);
  assert.equal(server.read('trips-staging').trips.length, 1);
});

test('dues are not added together twice', async () => {
  await admin.post('/api/rentals/invoices', { customerName: 'Imran', customerPhone: '9000000003', driverId: 'drv-3', driverName: 'Imran', driverPhone: '9000000003', vehicleRegistration: 'DL01AA0003', amount: 1000 });
  const open = invoicesOf('9000000003');
  assert.equal(open.length, 1);
  const health = await admin.get('/api/drivers/wallet-health');
  const row = health.body.data.drivers.find(d => d.id === 'drv-3');
  const due = open[0].balanceDue;
  assert.ok(due > 0);
  assert.equal(row.wallet.outstandingDues, due);
  const token = (await server.request('POST', '/api/auth/driver/register', { body: { identifier: '9000000003', password: 'imran-pass' } })).body.token;
  const me = await server.request('GET', '/api/auth/driver/me', { token });
  assert.equal(me.body.user.wallet.outstandingDues, due);
});

test('a wallet deduction cannot settle a paid or foreign invoice', async () => {
  const paid = invoicesOf('9000000002')[0];
  const before = driverOf('drv-1').wallet.spendableBalance;
  assert.equal((await admin.post('/api/drivers/drv-1/wallet/deduct', { amount: 10, invoiceId: paid.id })).status, 400);
  assert.equal(driverOf('drv-1').wallet.spendableBalance, before);
  assert.equal((await admin.post('/api/drivers/drv-1/wallet/deduct', { amount: 10, reason: 'Test' })).status, 200);
  assert.equal(driverOf('drv-1').wallet.spendableBalance, before - 10);
});

test('deposits and waived invoices are not revenue', async () => {
  const period = `from=${ist().slice(0, 8)}01&to=${ist()}`;
  const report = await admin.get(`/api/finance/reports/pnl?${period}`);
  assert.equal(report.status, 200);
  const sources = report.body.data.entries.map(e => e.sourceId);
  for (const invoice of server.read('invoices').invoices) {
    const counted = sources.includes(invoice.invoiceNumber);
    assert.equal(counted, invoice.source !== 'escrow-deposit' && invoice.status !== 'Waived', invoice.invoiceNumber);
  }
  assert.equal((await admin.get(`/api/finance/reports/cash-flow?${period}`)).status, 200);
  assert.equal((await admin.get('/api/finance/customer-soa/50%25%20off')).status, 404);
});
