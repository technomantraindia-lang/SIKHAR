import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { adminApi, ist, startServer } from './helpers.js';

let server;
let admin;
const vehicle = plate => server.read('fleet').vehicles.find(v => v.registration === plate);
const driver = id => server.read('drivers').drivers.find(d => d.id === id);

before(async () => {
  server = await startServer(data => {
    data.compliance.documents.push(
      { id: 'CMP-INS-007', vehicle: 'DL01AA0001', driver: 'Ravi', type: 'Insurance', docNumber: 'X', issuer: 'Y', expiryDate: ist(-1), status: 'Valid', daysRemaining: 90 },
      { id: 'CMP-PUC-003', vehicle: 'DL01AA0001', driver: 'Ravi', type: 'PUC', docNumber: 'X', issuer: 'Y', expiryDate: ist(), status: 'Valid', daysRemaining: 90 }
    );
  });
  admin = await adminApi(server);
});
after(() => server?.stop());

test('reading an unknown vehicle does not create one', async () => {
  assert.equal((await admin.get('/api/fleet/vehicles/ZZ99ZZ9999')).status, 404);
  assert.equal(server.read('fleet').vehicles.length, 4);
  assert.equal((await admin.get('/api/fleet/vehicles/dl01 aa0001')).status, 200);
});

test('vehicle status needs a value and works without stored metrics', async () => {
  assert.equal((await admin.put('/api/fleet/vehicles/DL01AA0004/status', {})).status, 400);
  assert.equal((await admin.put('/api/fleet/vehicles/DL01AA0004/status', { status: 'Breakdown' })).status, 200);
  assert.equal(server.read('fleet').summary.metrics.breakdown.value, 1);
});

test('a second temporary car still returns the driver to the first car', async () => {
  const assign = (newVehicleId, assignmentType) => admin.post('/api/assignments', { driverId: 'drv-1', newVehicleId, assignmentType, durationDays: 2 });
  assert.equal((await assign('DL01AA0001', 'permanent')).status, 201);
  assert.equal((await assign('DL01AA0002', 'temporary')).status, 201);
  const last = await assign('DL01AA0003', 'temporary');
  assert.equal(last.status, 201, last.text);
  assert.equal((await admin.post(`/api/assignments/${last.body.assignment.id}/revert`, {})).status, 200);
  assert.equal(driver('drv-1').vehicle.registration, 'DL01AA0001');
  assert.equal(vehicle('DL01AA0002').status, 'Ready to Deploy');
  assert.equal(vehicle('DL01AA0003').driver, 'Unassigned');
});

test('ticket: workshop, swap and resolution release everything', async () => {
  const created = await admin.post('/api/escalations', { driver: 'Ravi', driverId: 'drv-1', driverPhone: '9000000001', vehicle: 'DL01AA0001', priority: 'P1', problem: 'Brake noise' });
  assert.equal(created.status, 201, created.text);
  const { id } = created.body.ticket;
  assert.equal(created.body.ticket.messages.length, 1);
  assert.equal((await admin.post(`/api/escalations/${id}/send-maintenance`, { severity: 'Major' })).status, 200);
  assert.equal((await admin.post(`/api/escalations/${id}/send-maintenance`, { severity: 'Major' })).status, 200);
  assert.equal(server.read('maintenance').jobCards.length, 1);
  assert.equal(server.read('escalations').tickets[0].maintenanceState.previousStatus, 'On Road');
  assert.equal(vehicle('DL01AA0001').status, 'At Workshop');
  const free = (await admin.get('/api/escalations/available-swap-vehicles')).body.vehicles.map(v => v.registration);
  assert.ok(!free.includes('DL01AA0001'));
  const swap = await admin.post(`/api/escalations/${id}/swap-vehicle`, { swapRegistration: 'DL01AA0002' });
  assert.equal(swap.status, 200, swap.text);
  assert.equal(driver('drv-1').todayVehicle.registration, 'DL01AA0002');

  const closed = await admin.put(`/api/escalations/${id}`, { status: 'Resolved' });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.body.kpis.resolvedToday, 1);
  assert.equal(vehicle('DL01AA0001').status, 'On Road');
  assert.equal(vehicle('DL01AA0002').status, 'Ready to Deploy');
  assert.ok(!driver('drv-1').todayVehicle);
});

test('a disputed trip opens a complete ticket', async () => {
  const trip = await admin.post('/api/trips', { vehicle: 'DL01AA0001', driver: 'Ravi', driverPhone: '9000000001', grossFare: 200, status: 'Completed' });
  assert.equal(trip.status, 201, trip.text);
  const { escalationId } = (await admin.post(`/api/trips/${trip.body.trip.id}/escalate`, { priority: 'P2' })).body;
  assert.equal((await admin.post(`/api/escalations/${escalationId}/notes`, { note: 'Checked' })).status, 200);
  assert.equal((await admin.put(`/api/escalations/${escalationId}`, { status: 'Closed' })).status, 200);
  assert.equal(server.read('escalations').tickets.find(t => t.id === escalationId).driverId, 'drv-1');
});

test('trip import skips repeats and incomplete rows', async () => {
  const trips = [{ partnerTripId: 'P1', vehicle: 'DL01AA0001', driver: 'Ravi', grossFare: 100 }, { partnerTripId: 'P2', grossFare: 100 }];
  await admin.post('/api/trips/import', { trips });
  await admin.post('/api/trips/import', { trips });
  assert.equal(server.read('trips').trips.filter(t => t.partnerTripId === 'P1').length, 1);
  assert.equal(server.read('trips').trips.filter(t => t.partnerTripId === 'P2').length, 0);
});

test('compliance status follows the expiry date', async () => {
  const { documents, kpis } = (await admin.get('/api/compliance')).body.data;
  assert.equal(documents.find(d => d.id === 'CMP-INS-007').status, 'Breached');
  assert.equal(documents.find(d => d.id === 'CMP-PUC-003').status, 'Expiring Soon');
  assert.equal(kpis.breachedExpired, 1);
  const added = await admin.post('/api/compliance/document', { vehicle: 'DL01AA0002', type: 'Permit', docNumber: 'N', expiryDate: ist(90) });
  assert.equal(added.body.document.id, 'CMP-PER-008');
});

test('a challan deduction takes the money once', async () => {
  const before = driver('drv-1').wallet.spendableBalance;
  const { challan } = (await admin.post('/api/compliance/challan', { challanNumber: 'C1', vehicle: 'DL01AA0001', driver: 'Ravi', violation: 'Speed', fineAmount: 500 })).body;
  assert.equal((await admin.put(`/api/compliance/challan/${challan.id}/deduct-wallet`)).status, 200);
  assert.equal((await admin.put(`/api/compliance/challan/${challan.id}/deduct-wallet`)).status, 409);
  assert.equal((await admin.post(`/api/compliance/challan/${challan.id}/pay`, { paymentMethod: 'Driver Wallet' })).status, 200);
  assert.equal(driver('drv-1').wallet.spendableBalance, before - 500);
  const unknown = (await admin.post('/api/compliance/challan', { challanNumber: 'C2', vehicle: 'DL01AA0002', driver: 'Nobody', violation: 'Speed', fineAmount: 500 })).body.challan;
  assert.equal((await admin.put(`/api/compliance/challan/${unknown.id}/deduct-wallet`)).status, 400);
});

test('releasing a job card frees the vehicle', async () => {
  const { jobCard } = (await admin.post('/api/maintenance/job-cards', { vehicle: 'DL01AA0004', initialStageIndex: 3, estimateAmount: 1000 })).body;
  assert.equal(jobCard.stageIndex, 3);
  assert.equal(jobCard.estimate.total, 1000);
  assert.equal(jobCard.estimate.gst, 0);
  assert.equal(vehicle('DL01AA0004').status, 'At Workshop');
  const edited = await admin.put(`/api/maintenance/${jobCard.id}`, {
    workshop: 'Sikhar In-House Yard',
    priority: 'High',
    odometer: '42,100 km',
    complaint: 'Updated brake & AC inspection'
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.jobCard.workshop, 'Sikhar In-House Yard');
  assert.equal(edited.body.jobCard.priority, 'High');
  assert.equal(edited.body.jobCard.odometer, '42,100 km');
  const moved = await admin.patch(`/api/maintenance/${jobCard.id}/advance-stage`, { targetStageIndex: 5 });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.jobCard.stageName, 'Work In Progress');
  assert.equal((await admin.get('/api/maintenance')).body.kpis.paymentsDue, 0);
  assert.equal((await admin.post(`/api/maintenance/${jobCard.id}/release`, {})).status, 200);
  assert.equal(vehicle('DL01AA0004').status, 'Ready to Deploy');
});

test('charging must be stopped before it is settled', async () => {
  const { session } = (await admin.post('/api/fuel/session/start', { vehicle: 'DL01AA0001', driver: 'Ravi' })).body;
  assert.equal((await admin.post(`/api/fuel/session/${session.id}/settle`)).status, 400);
  await admin.post(`/api/fuel/session/${session.id}/stop`);
  assert.equal((await admin.post(`/api/fuel/session/${session.id}/settle`)).status, 200);
});

test('a damaged data file is reported and not replaced', async () => {
  const good = server.read('trips');
  server.write('trips', '{"trips": [');
  assert.equal((await server.request('PUT', '/api/v1/fleet/on_order_status/RDX', { body: { status: 'dropped', tripFare: 1 } })).status, 500);
  assert.equal((await admin.get('/api/trips')).status, 500);
  assert.throws(() => server.read('trips'));
  server.write('trips', good);
  assert.equal((await admin.get('/api/trips')).status, 200);
});

test('the dashboard shows current records', async () => {
  const { live } = (await admin.get('/api/dashboard')).body.data;
  const { vehicles } = (await admin.get('/api/fleet')).body.data;
  const { fleet, alerts } = (await admin.get('/api/dashboard/status')).body.data;
  assert.equal(live.date, ist());
  assert.equal(fleet.total, vehicles.length);
  assert.equal(fleet.onRoad, vehicles.filter(v => v.status === 'On Road').length);
  assert.equal(Object.values(fleet).reduce((a, b) => a + b, 0), fleet.total * 2);
  assert.ok(alerts.every(a => a.count > 0));
  assert.deepEqual(live.revenue.daily.map(d => d.date), [-6, -5, -4, -3, -2, -1, 0].map(ist));
  const { invoices } = server.read('invoices');
  const billed = invoices.filter(i => i.source !== 'escrow-deposit' && i.status !== 'Waived' && i.invoiceDate.slice(0, 10) === ist());
  assert.ok(live.revenue.daily[6].amount >= billed.reduce((sum, i) => sum + Number(i.baseAmount || 0), 0) - 0.01);
  assert.equal((await server.request('GET', '/api/dashboard/status')).status, 401);
});
