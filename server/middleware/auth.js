import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonCached } from '../utils/jsonStore.js';
import { hashToken, hasSession } from '../utils/sessions.js';
import { matchesDriver } from '../utils/driverMatch.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataFile = name => path.join(__dirname, '../data', name);

const PUBLIC_ROUTES = [
  ['GET', /^\/api\/health\/?$/],
  ['POST', /^\/api\/auth\/login\/?$/],
  ['POST', /^\/api\/auth\/driver\/(check-email|register|login)\/?$/],
  // Rapido / Zaptric webhooks use their own API key, see rapidoRoutes.js.
  ['PUT', /^\/(staging\/)?api\/v1\/fleet\/((prod|staging|stage)\/)?on_order_status(\/[^/]+)?\/?$/],
  ['PUT', /^\/(staging\/)?api\/v1\/fleet\/(staging\/)?login_hours\/?$/],
  ['POST', /^\/(staging\/)?api\/v1\/fleet\/(staging\/)?login_hours\/?$/]
];

function readToken(req) {
  // PHP hosting can drop the Authorization header, so the app also sends its own header.
  const custom = req.get('x-sikhar-session');
  if (custom) return custom.trim();
  const authorization = req.get('authorization') || '';
  return authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
}

function findSession(token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const adminFile = readJsonCached(dataFile('admin.json'), {});
  if (hasSession(adminFile.sessions, tokenHash)) return { role: 'admin', tokenHash };
  const drivers = readJsonCached(dataFile('drivers.json'), { drivers: [] }).drivers || [];
  const driver = drivers.find(item => hasSession(item.sessions, tokenHash));
  return driver ? { role: 'driver', driver, tokenHash } : null;
}

function setQuery(req, values) {
  // req.query is a getter in Express 5.
  Object.defineProperty(req, 'query', { value: { ...req.query, ...values }, configurable: true, writable: true });
}

// Every entry limits the request to the signed-in driver's own records.
// Return false to refuse the request. Anything not listed is admin only.
const DRIVER_ROUTES = [
  ['GET', /^\/api\/auth\/driver\/me\/?$/, () => true],
  ['POST', /^\/api\/auth\/logout\/?$/, () => true],
  ['GET', /^\/api\/rentals\/(driver-summary|invoices)\/?$/, (req, driver) => {
    setQuery(req, { driverId: driver.id || '', driverPhone: driver.phone || '', driverName: driver.name || '' });
    return true;
  }],
  ['POST', /^\/api\/rentals\/invoices\/([^/]+)\/(pay-wallet|pay-razorpay-demo)\/?$/, (req, driver, match) => {
    const invoices = readJsonCached(dataFile('invoices.json'), { invoices: [] }).invoices || [];
    const invoice = invoices.find(item => item.id === match[1] || item.invoiceNumber === match[1]);
    return Boolean(invoice && matchesDriver(driver, invoice));
  }],
  ['GET', /^\/api\/drivers\/([^/]+)\/documents\/?$/, (req, driver, match) => match[1] === driver.id],
  ['POST', /^\/api\/drivers\/([^/]+)\/wallet\/topup-razorpay-demo\/?$/, (req, driver, match) => match[1] === driver.id],
  ['POST', /^\/api\/rentals\/leaves\/?$/, (req, driver) => {
    const { leaseId, leaseNumber } = req.body || {};
    if (leaseId || leaseNumber) {
      const leases = readJsonCached(dataFile('leases.json'), { leases: [] }).leases || [];
      const lease = leases.find(item => (leaseId && item.id === leaseId) || (leaseNumber && item.leaseNumber === leaseNumber));
      if (lease && !matchesDriver(driver, lease)) return false;
    }
    req.body = { ...req.body, driverId: driver.id, driverPhone: driver.phone, driverName: driver.name, source: 'driver', adminNote: '' };
    return true;
  }],
  ['GET', /^\/api\/escalations\/?$/, (req, driver) => {
    setQuery(req, { driverId: driver.id || '', phone: driver.phone || '', driver: driver.name || '' });
    return true;
  }],
  ['POST', /^\/api\/escalations\/?$/, (req, driver) => {
    req.body = { ...req.body, driver: driver.name, driverId: driver.id, driverPhone: driver.phone, owner: 'Auto Assign', source: 'Driver App SOS' };
    return true;
  }]
];

export function authMiddleware() {
  return (req, res, next) => {
    // The router ignores letter case, so the check must as well.
    const lowerPath = req.path.toLowerCase();
    if (!lowerPath.startsWith('/api') && !lowerPath.startsWith('/staging/api')) return next();
    if (req.method === 'OPTIONS') return next();
    if (PUBLIC_ROUTES.some(([method, pattern]) => method === req.method && pattern.test(lowerPath))) return next();

    const session = findSession(readToken(req));
    if (!session) {
      return res.status(401).json({ success: false, code: 'SESSION_REQUIRED', message: 'Your session has expired. Please sign in again.' });
    }
    req.auth = session;
    if (session.role === 'admin') return next();

    for (const [method, pattern, allow] of DRIVER_ROUTES) {
      if (method !== req.method || !pattern.test(lowerPath)) continue;
      let decoded;
      try {
        decoded = decodeURIComponent(req.path);
      } catch {
        break;
      }
      const match = decoded.match(new RegExp(pattern.source, 'i'));
      if (match && allow(req, session.driver, match)) return next();
      break;
    }
    return res.status(403).json({ success: false, code: 'NOT_ALLOWED', message: 'This account cannot open or change this record.' });
  };
}
