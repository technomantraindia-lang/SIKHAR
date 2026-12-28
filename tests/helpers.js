import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Starts the real server on a copy with its own small data set. The database address
// leads nowhere, so tests can never reach live records.
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(testsDir);
const HOUR = 3600000;

export const ist = (days = 0) => new Date(Date.now() + 5.5 * HOUR + days * 24 * HOUR).toISOString().slice(0, 10);

const wallet = (balance = 0) => ({
  postedBalance: balance, activeHolds: 0, spendableBalance: balance, outstandingDues: 0,
  pendingLeaseDues: 0, pendingLeases: [], status: 'Healthy', recentTransactions: []
});
const driver = (id, name, phone, balance) => ({ id, name, phone, email: `${id}@example.com`, status: 'Ready', vehicle: null, wallet: wallet(balance) });
const vehicle = (registration, extra = {}) => ({
  id: registration, registration, model: 'Test Car', category: 'Test Car', type: 'CNG', driver: 'Unassigned', status: 'Ready to Deploy', ...extra
});

export function fixtures() {
  return {
    admin: { admin: { email: 'admin@example.com', password: 'admin-pass', name: 'Admin' } },
    drivers: {
      summary: {},
      drivers: [
        driver('drv-1', 'Ravi', '+91 90000 00001', 5000),
        driver('drv-2', 'Asha', '9000000002', 0),
        driver('drv-3', 'Imran', '9000000003', 100)
      ]
    },
    fleet: { summary: { metrics: {} }, vehicles: [vehicle('DL01AA0001'), vehicle('DL01AA0002'), vehicle('DL01AA0003'), vehicle('DL01AA0004')] },
    leases: { summary: {}, leases: [], leaves: [] },
    invoices: { summary: {}, invoices: [] },
    trips: { kpis: {}, trips: [] },
    'trips-staging': { kpis: {}, trips: [] },
    assignments: { activeAssignments: [], history: [] },
    escalations: { kpis: {}, categories: [], tickets: [] },
    maintenance: { kpis: {}, stages: [], jobCards: [] },
    fuel: { kpis: {}, chargingSessions: [], fuelLogs: [], partnerStations: [] },
    compliance: { kpis: {}, documents: [], challans: [] },
    dashboard: {},
    options: {}
  };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().on('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

export async function startServer(change = () => {}, env = {}) {
  const base = path.join(testsDir, '.tmp');
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'run-'));
  fs.cpSync(path.join(root, 'server'), path.join(dir, 'server'), {
    recursive: true,
    filter: source => path.basename(source) !== 'data'
  });
  const dataDir = path.join(dir, 'server', 'data');
  fs.mkdirSync(dataDir);
  const data = fixtures();
  change(data);
  Object.entries(data).forEach(([name, value]) => fs.writeFileSync(path.join(dataDir, `${name}.json`), JSON.stringify(value)));

  const port = await freePort();
  const cleanEnv = { ...process.env };
  ['REQUIRE_LIVE_DB', 'SOCKET_PATH', 'NODE_ENV', 'NODE_TEST_CONTEXT'].forEach(name => delete cleanEnv[name]);
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: dir,
    env: { ...cleanEnv, PORT: String(port), DB_HOST: '127.0.0.1', DB_PORT: '1', DB_USER: 'x', DB_PASSWORD: 'x', DB_NAME: 'x', ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  child.stdout.on('data', chunk => { log += chunk; });
  child.stderr.on('data', chunk => { log += chunk; });

  const server = {
    get log() { return log; },
    file: name => path.join(dataDir, `${name}.json`),
    read: name => JSON.parse(fs.readFileSync(path.join(dataDir, `${name}.json`), 'utf8')),
    write: (name, value) => fs.writeFileSync(path.join(dataDir, `${name}.json`), typeof value === 'string' ? value : JSON.stringify(value)),
    async request(method, url, { token, body, headers } = {}) {
      const response = await fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Sikhar-Session': token } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, body: json, text };
    },
    async stop() {
      if (child.exitCode === null) {
        const closed = new Promise(resolve => child.once('close', resolve));
        child.kill();
        await closed;
      }
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };

  for (let attempt = 0; ; attempt++) {
    try {
      if ((await server.request('GET', '/api/health')).status === 200) break;
    } catch { /* not listening yet */ }
    if (attempt > 150 || child.exitCode !== null) {
      const output = log;
      await server.stop();
      throw new Error(`The test server did not start:\n${output}`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return server;
}

export async function signInAdmin(server) {
  const result = await server.request('POST', '/api/auth/login', { body: { email: 'admin@example.com', password: 'admin-pass' } });
  if (result.status !== 200) throw new Error(`Admin sign-in failed: ${result.text}`);
  return result.body.token;
}

// Short form for a signed-in admin: api.get(url), api.post(url, body) ...
export async function adminApi(server) {
  const token = await signInAdmin(server);
  const call = method => (url, body) => server.request(method, url, { token, body });
  return { token, get: call('GET'), post: call('POST'), put: call('PUT'), patch: call('PATCH'), delete: call('DELETE') };
}

export function leaseBody(extra = {}) {
  return {
    customerName: 'Ravi', customerPhone: '9000000001', driverId: 'drv-1', driverName: 'Ravi', driverPhone: '9000000001',
    drivingLicence: 'DL-1', vehicleRegistration: 'DL01AA0001', vehicleModel: 'Test Car', vehicleType: 'CNG',
    dealType: 'Fixed Lease', billingFrequency: 'Daily', rateAmount: 1000, baseRateAmount: 1000, taxPercent: 5,
    securityDeposit: 2000, isDepositConfirmed: true, agreementSigned: true, autoActivate: true,
    startDate: ist(), endDate: ist(60), ...extra
  };
}

export function rapidoOrder(server, orderId, fare, extra = {}) {
  return server.request('PUT', `/api/v1/fleet/on_order_status/${orderId}`, {
    body: { phone: '9000000002', vehicleNumber: 'DL01AA0002', status: 'dropped', tripFare: fare, captainEarnings: fare, ...extra }
  });
}
