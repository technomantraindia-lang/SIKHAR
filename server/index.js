import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import fleetRoutes from './routes/fleetRoutes.js';
import driverRoutes from './routes/driverRoutes.js';
import assignmentRoutes from './routes/assignmentRoutes.js';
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
import { hydrateOperationalDomains, operationalSnapshotStatus, operationalStorageMiddleware } from './config/operationalStore.js';

// Catch unhandled errors so they show in logs instead of silent death
process.on('uncaughtException', (err) => {
  console.error('🔥 UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('🔥 UNHANDLED REJECTION:', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Enable Cross-Origin Resource Sharing and JSON Body Parsing (25MB for document photos)
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Persist every successful admin mutation to MySQL before returning the response.
app.use(operationalStorageMiddleware());

// API Health Check
app.get('/api/health', (req, res) => {
  const dbInfo = getDbStatus();
  res.json({
    status: 'ONLINE',
    service: 'Sikhar Fleet Backend Server',
    database: {
      name: dbInfo.database,
      user: dbInfo.user,
      host: dbInfo.host,
      connected: dbInfo.isConnected
    },
    storageMode: dbInfo.isConnected
      ? 'MySQL primary: operational snapshots + finance ledger; JSON is a local cache'
      : 'Local Filesystem JSON (server/data/) Fallback',
    operationalStorage: operationalSnapshotStatus(),
    timestamp: new Date().toISOString()
  });
});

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

// Serve Frontend Vite Static Build (dist) if it exists
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));

// For SPA routing: serve index.html for any GET route that is not /api
// Using middleware instead of app.get('*') to prevent Express 5 / path-to-regexp crash
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    const indexPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexPath)) {
      return res.sendFile(indexPath);
    }
  }
  next();
});

// Start Server on 0.0.0.0
const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`=======================================================`);
  console.log(`🚀 SIKHAR FLEET NODE.JS BACKEND RUNNING ON PORT ${PORT}`);
  console.log(`🔒 Authentication: /api/auth/login (Admin Only)`);
  console.log(`📊 Dashboard API:  /api/dashboard`);
  console.log(`=======================================================`);

  // Run database connection test
  try {
    const dbResult = await testDbConnection();
    if (dbResult.success && process.env.SKIP_OPERATIONAL_HYDRATION !== 'true') await hydrateOperationalDomains();
    reconcileExpiredLeases();
    reconcileDailyLeaseInvoices();
    setInterval(() => {
      try {
        reconcileExpiredLeases();
        reconcileDailyLeaseInvoices();
      } catch (err) {
        console.error('Periodic lease/invoice check error:', err);
      }
    }, 15 * 60 * 1000).unref();
  } catch (err) {
    console.error('DB test error on startup:', err);
  }
});

server.on('error', (err) => {
  console.error('🔥 SERVER LISTEN ERROR:', err);
});

export default app;
