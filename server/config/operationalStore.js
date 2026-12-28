import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, withTransaction } from './db.js';
import { restoreWrites, trackWrites, writeTextAtomic } from '../utils/jsonStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');

const SNAPSHOTS = {
  admin: 'admin.json',
  dashboard: 'dashboard.json',
  fleet: 'fleet.json',
  drivers: 'drivers.json',
  assignments: 'assignments.json',
  leases: 'leases.json',
  invoices: 'invoices.json',
  escalations: 'escalations.json',
  trips: 'trips.json',
  maintenance: 'maintenance.json',
  fuel: 'fuel.json',
  compliance: 'compliance.json',
  rapidoLoginHours: 'rapido-login-hours.json'
};

const DOMAIN_BY_FILE = new Map(Object.entries(SNAPSHOTS).map(([domain, file]) => [file, domain]));

let schemaPromise;

// True once the local files are known to match MySQL. Saving before that could
// replace newer database content with an old local copy.
let synchronized = false;

function fileForDomain(domain) {
  return path.join(DATA_DIR, SNAPSHOTS[domain]);
}

export function requiresLiveDatabase() {
  return process.env.REQUIRE_LIVE_DB === 'true' || process.env.NODE_ENV === 'production' || Boolean(process.env.SOCKET_PATH);
}

// Background jobs must not change local files that will be replaced from MySQL.
export function isStoreWritable() {
  return synchronized || !requiresLiveDatabase();
}

export async function ensureOperationalStoreSchema() {
  if (!schemaPromise) {
    schemaPromise = query(`
      CREATE TABLE IF NOT EXISTS admin_operational_snapshots (
        domain VARCHAR(80) NOT NULL,
        payload LONGTEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (domain)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `).catch(error => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

async function saveDomains(domains) {
  await ensureOperationalStoreSchema();
  await withTransaction(async execute => {
    for (const domain of domains) {
      await execute(
        `INSERT INTO admin_operational_snapshots (domain, payload)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP`,
        [domain, fs.readFileSync(fileForDomain(domain), 'utf8')]
      );
    }
  });
}

// For maintenance scripts. Requests and background jobs are saved automatically.
export async function persistOperationalDomains(domains) {
  const known = [...new Set(domains)].filter(domain => SNAPSHOTS[domain]);
  if (!known.length) return { saved: [], storage: 'not-required' };
  await saveDomains(known);
  return { saved: known, storage: 'mysql' };
}

// Saves run one after another. Requests that arrive during a save share the next one,
// which reads the newest files, so an older copy can never overwrite a newer one.
let tail = Promise.resolve();
let waitingBatch = null;

function undoBatches(batches) {
  for (const batch of [...batches].reverse()) {
    for (const writes of [...batch.undo].reverse()) restoreWrites(writes);
  }
}

async function runBatch(batch) {
  if (waitingBatch === batch) waitingBatch = null;
  if (batch.error) throw batch.error;
  try {
    await saveDomains([...batch.domains]);
  } catch (error) {
    if (requiresLiveDatabase()) {
      // Changes waiting behind this save were built on top of it, so they fail with it.
      const failed = [batch];
      if (waitingBatch) {
        waitingBatch.error = error;
        failed.push(waitingBatch);
        waitingBatch = null;
      }
      undoBatches(failed);
      synchronized = false;
    }
    throw error;
  }
}

function enqueueSave(domains, writes) {
  if (!waitingBatch) {
    const batch = { domains: new Set(), undo: [], error: null };
    waitingBatch = batch;
    batch.promise = tail.then(() => runBatch(batch));
    tail = batch.promise.catch(() => {});
  }
  domains.forEach(domain => waitingBatch.domains.add(domain));
  waitingBatch.undo.push(writes);
  return waitingBatch.promise;
}

function domainsForWrites(writes) {
  return [...writes.keys()]
    .filter(filePath => path.dirname(filePath) === DATA_DIR)
    .map(filePath => DOMAIN_BY_FILE.get(path.basename(filePath)))
    .filter(Boolean);
}

async function loadFromDatabase() {
  await ensureOperationalStoreSchema();
  const rows = (await query('SELECT domain, payload FROM admin_operational_snapshots'))
    .filter(row => SNAPSHOTS[row.domain] && typeof row.payload === 'string');

  if (!rows.length) {
    if (process.env.MIGRATE_JSON_TO_SQL === 'true') {
      const domains = Object.keys(SNAPSHOTS).filter(domain => fs.existsSync(fileForDomain(domain)));
      await saveDomains(domains);
      synchronized = true;
      return { saved: domains, storage: 'mysql' };
    }
    synchronized = true;
    return {
      hydrated: [],
      storage: 'mysql',
      migrationRequired: true,
      message: 'No operational snapshots exist yet. JSON-to-SQL migration is explicit.'
    };
  }

  // Check every payload before replacing any file.
  rows.forEach(row => JSON.parse(row.payload));
  rows.forEach(row => writeTextAtomic(fileForDomain(row.domain), row.payload));
  synchronized = true;
  return { hydrated: rows.map(row => row.domain), storage: 'mysql' };
}

export function hydrateOperationalDomains() {
  const result = tail.then(loadFromDatabase);
  tail = result.catch(() => {});
  return result;
}

// The operator chose to start from the local files, so they are the accepted state.
export function acceptLocalState() {
  synchronized = true;
}

let resyncPromise = null;
function ensureSynchronized() {
  if (synchronized) return Promise.resolve();
  if (!resyncPromise) {
    resyncPromise = hydrateOperationalDomains().finally(() => {
      resyncPromise = null;
    });
  }
  return resyncPromise;
}

// Runs a background job and saves whatever it changed.
export async function runAndPersist(job) {
  if (requiresLiveDatabase()) await ensureSynchronized();
  const writes = new Map();
  try {
    trackWrites(writes, job);
  } catch (error) {
    restoreWrites(writes);
    throw error;
  }
  const domains = domainsForWrites(writes);
  if (domains.length && synchronized) await enqueueSave(domains, writes);
}

const LIVE_DATABASE_REQUIRED = {
  success: false,
  message: 'This admin change was not saved because the live SQL database is unavailable.',
  code: 'LIVE_DATABASE_REQUIRED'
};

export function operationalStorageMiddleware() {
  return async (req, res, next) => {
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);

    if (mutating && requiresLiveDatabase() && !synchronized) {
      try {
        await ensureSynchronized();
      } catch (error) {
        console.error(`Refused ${req.method} ${req.path}, database unavailable:`, error.code || error.message);
        return res.status(503).json(LIVE_DATABASE_REQUIRED);
      }
    }

    const writes = new Map();
    const originalJson = res.json.bind(res);
    let handled = false;

    res.json = body => {
      if (handled) return res;
      handled = true;
      if (!writes.size) return originalJson(body);

      // A crash part-way through may have changed only some of the files.
      if (mutating && res.statusCode >= 500) {
        restoreWrites(writes);
        return originalJson(body);
      }

      const domains = domainsForWrites(writes);
      if (!domains.length) return originalJson(body);

      if (!synchronized) {
        res.setHeader('X-Storage-Mode', 'local-fallback');
        return originalJson(body);
      }

      const saved = enqueueSave(domains, writes);
      const logFailure = error =>
        console.error(`Live SQL persistence failed for ${req.method} ${req.path}:`, error.code || error.message);

      if (!mutating) {
        saved.catch(logFailure);
        return originalJson(body);
      }

      saved
        .then(() => originalJson(body))
        .catch(error => {
          logFailure(error);
          if (requiresLiveDatabase()) {
            res.status(503);
            return originalJson(LIVE_DATABASE_REQUIRED);
          }
          res.setHeader('X-Storage-Mode', 'local-fallback');
          return originalJson(body);
        });
      return res;
    };

    trackWrites(writes, next);
  };
}

export function operationalSnapshotStatus() {
  return {
    sourceOfTruth: 'mysql',
    localCache: 'server/data/*.json',
    synchronized,
    liveWritesRequired: requiresLiveDatabase(),
    jsonToSqlMigration: 'explicit-only',
    migrationEnabled: process.env.MIGRATE_JSON_TO_SQL === 'true',
    domains: Object.keys(SNAPSHOTS)
  };
}
