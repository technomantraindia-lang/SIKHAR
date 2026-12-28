import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml } from '../src/utils/escapeHtml.js';
import { parseTripStatement } from '../src/utils/tripStatementCsv.js';

test('a partner statement is read by its column names', () => {
  const trips = parseTripStatement('\uFEFFTrip ID,Vehicle Number,Driver Name,Gross Fare,Pickup\r\nR1,DL01,"Kumar, Raj","₹1,250.50"\r\nR2,DL02,Asha,90,"A ""B"""\r\n\r\n');
  assert.deepEqual(trips[0], { partnerTripId: 'R1', vehicle: 'DL01', driver: 'Kumar, Raj', grossFare: 1250.5 });
  assert.equal(trips[1].pickupLocation, 'A "B"');
  assert.throws(() => parseTripStatement('Vehicle,Driver\nA,B'), /Gross Fare/);
});

test('record texts cannot add HTML', () => {
  assert.deepEqual(escapeHtml({ a: '<b>"x"</b>', n: 1, l: ["'"] }), { a: '&lt;b&gt;&quot;x&quot;&lt;/b&gt;', n: 1, l: ['&#39;'] });
});
