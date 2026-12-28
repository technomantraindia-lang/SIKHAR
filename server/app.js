import './config/timezone.js';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import fleetRoutes from './routes/fleetRoutes.js';
import driverRoutes from './routes/driverRoutes.js';
import assignmentRoutes, { syncAndExpireAssignments } from './routes/assignmentRoutes.js';
import rentalRoutes, { reconcileExpiredLeases, reconcileDailyLeaseInvoices } from './routes/rentalRoutes.js';
import escalationRoutes from './routes/escalationRoutes.js';
import tripRoutes from './routes/tripRoutes.js';
import maintenanceRoutes from './routes/maintenanceRoutes.js';
import fuelRoutes from './routes/fuelRoutes.js';
import complianceRoutes from './routes/complianceRoutes.js';
import ocrRoutes from './routes/ocrRoutes.js';
import rapidoRoutes from './routes/rapidoRoutes.js';
import financeRoutes from './routes/financeRoutes.js';
import optionsRoutes from './routes/optionsRoutes.js';
import { testDbConnection, getDbStatus } from './config/db.js';
import {
  acceptLocalState,
  hydrateOperationalDomains,
  operationalSnapshotStatus,
  operationalStorageMiddleware,
  runAndPersist
} from './config/operationalStore.js';
import { authMiddleware } from './middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../dist');
const RECONCILE_INTERVAL_MS = 15 * 60 * 1000;

// Catch unhandled errors so they show in logs instead of silent death
process.on('uncaughtException', (err) => {
  console.error('🔥 UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('🔥 UNHANDLED REJECTION:', reason);
});

// API calls wait here until the start-up data load has finished.
let markReady;
const startupFinished = new Promise(resolve => { markReady = resolve; });

const app = express();

app.use(cors());

// API Health Check
app.get('/api/health', (req, res) => {
  const dbInfo = getDbStatus();
  res.json({
    status: 'ONLINE',
    service: 'Sikhar Fleet Backend Server',
    database: { connected: dbInfo.isConnected },
    storageMode: dbInfo.isConnected
      ? 'MySQL primary: operational snapshots + finance ledger; JSON is a local cache'
      : 'Local Filesystem JSON (server/data/) Fallback',
    operationalStorage: operationalSnapshotStatus(),
    timestamp: new Date().toISOString()
  });
});

app.use(['/api', '/staging/api'], (req, res, next) => {
  startupFinished.then(() => next());
});

// JSON body parsing (25MB for document photos)
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

app.use(authMiddleware());

// Saves every file changed by a request to MySQL before the response is sent.
app.use(operationalStorageMiddleware());

// Database Status & Diagnostics API
app.get('/api/db-status', async (req, res) => {
  const status = await testDbConnection();
  res.json(status);
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/fleet', fleetRoutes);
app.use('/api/drivers', driverRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/rentals', rentalRoutes);
app.use('/api/escalations', escalationRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/fuel', fuelRoutes);
app.use('/api/compliance', complianceRoutes);
app.use('/api/ocr', ocrRoutes);
app.use('/api/v1/fleet', rapidoRoutes);
app.use('/staging/api/v1/fleet', rapidoRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/options', optionsRoutes);

// Serve Frontend Vite Static Build (dist)
app.use(express.static(distPath));

// For SPA routing: serve index.html for any GET request that is not /api
// Using middleware instead of app.get('*') to prevent Express 5 / path-to-regexp crash
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    const indexPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  }
  next();
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'This address does not exist.' });
});

// Last error handler: always answer with JSON and keep internal details in the log.
app.use((err, req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(`Request failed: ${req.method} ${req.path}`, err);
  if (res.headersSent) return res.end();
  res.status(status).json({
    success: false,
    message: status === 413
      ? 'The uploaded file is too large.'
      : status === 500
        ? 'The server could not complete this request.'
        : 'The request could not be read.'
  });
});

async function reconcileLeases() {
  try {
    await runAndPersist(() => {
      syncAndExpireAssignments();
      reconcileExpiredLeases();
      reconcileDailyLeaseInvoices();
    });
  } catch (err) {
    console.error('Periodic lease/invoice check error:', err);
  }
}

// Call once, after the server has started to listen.
export async function initializeData() {
  try {
    const dbResult = await testDbConnection();
    if (process.env.SKIP_OPERATIONAL_HYDRATION === 'true') acceptLocalState();
    else if (dbResult.success) await hydrateOperationalDomains();
  } catch (err) {
    console.error('Start-up data load failed:', err);
  }
  markReady();
  await reconcileLeases();
  setInterval(reconcileLeases, RECONCILE_INTERVAL_MS).unref();
}

export default app;
