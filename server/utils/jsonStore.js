import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'async_hooks';

// Single access point for the JSON files in server/data.
// - Writes are atomic (temporary file, then rename), so a crash cannot leave half a file.
// - An unreadable file throws. Returning an empty fallback would let the next write erase real data.
// - Writes made while handling a request are tracked, so they can be saved to MySQL or undone.

const writeTracker = new AsyncLocalStorage();
const parsedCache = new Map();

// Large machine-written files are stored without indentation.
const COMPACT_FILES = new Set(['trips.json']);

export function readJsonFile(filePath, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path.basename(filePath)} is not valid JSON: ${error.message}`, { cause: error });
  }
}

// Shared parsed copy, reused until the file changes. Callers must treat the result as read-only.
export function readJsonCached(filePath, fallback) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
  const cached = parsedCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.data;
  const data = readJsonFile(filePath, fallback);
  parsedCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, data });
  return data;
}

export function writeTextAtomic(filePath, text) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, text, 'utf8');
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(tempPath, filePath);
      break;
    } catch (error) {
      // Windows refuses the rename for a moment while another program has the file open.
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) {
        fs.rmSync(tempPath, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1));
    }
  }
  parsedCache.delete(filePath);
}

export function writeJsonFile(filePath, data) {
  const tracked = writeTracker.getStore();
  if (tracked && !tracked.has(filePath)) {
    tracked.set(filePath, fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null);
  }
  const compact = COMPACT_FILES.has(path.basename(filePath));
  writeTextAtomic(filePath, compact ? JSON.stringify(data) : JSON.stringify(data, null, 2));
  return true;
}

// Runs fn and records, for each file it writes, the content the file had before the first write.
export function trackWrites(writes, fn) {
  return writeTracker.run(writes, fn);
}

export function restoreWrites(writes) {
  for (const [filePath, previous] of writes) {
    if (previous === null) {
      fs.rmSync(filePath, { force: true });
      parsedCache.delete(filePath);
    } else {
      writeTextAtomic(filePath, previous);
    }
  }
}
