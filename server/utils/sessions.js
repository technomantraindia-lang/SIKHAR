import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const SESSION_DAYS = 30;
const MAX_SESSIONS = 10;

// Only the hash is stored, so a copy of the data files does not contain usable sessions.
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function issueSession(existing = []) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const active = (Array.isArray(existing) ? existing : []).filter(session => Date.parse(session.expiresAt) > now);
  const session = {
    tokenHash: hashToken(token),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_DAYS * 86400000).toISOString()
  };
  return { token, sessions: [session, ...active].slice(0, MAX_SESSIONS) };
}

export function hasSession(sessions, tokenHash) {
  return Array.isArray(sessions) && sessions.some(session =>
    session.tokenHash === tokenHash && Date.parse(session.expiresAt) > Date.now()
  );
}

export function hashSecret(secret) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(String(secret), salt, 32).toString('hex')}`;
}

export function isHashedSecret(stored) {
  return String(stored || '').startsWith('scrypt$');
}

// Accepts the older plain-text values too. The sign-in routes replace those with a hash.
export function verifySecret(secret, stored) {
  if (!stored || secret === undefined || secret === null || secret === '') return false;
  if (!isHashedSecret(stored)) return String(stored) === String(secret);
  const [, salt, expected] = String(stored).split('$');
  const actual = scryptSync(String(secret), salt, 32);
  const expectedBuffer = Buffer.from(expected || '', 'hex');
  return expectedBuffer.length === actual.length && timingSafeEqual(expectedBuffer, actual);
}

// Slows down guessing of short PINs. Counted per account in this process.
const failures = new Map();
const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;

export function isSignInBlocked(account) {
  const entry = failures.get(account);
  if (!entry) return false;
  if (Date.now() - entry.since > WINDOW_MS) {
    failures.delete(account);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordSignInFailure(account) {
  if (failures.size > 5000) failures.clear();
  const entry = failures.get(account);
  if (entry && Date.now() - entry.since <= WINDOW_MS) entry.count += 1;
  else failures.set(account, { count: 1, since: Date.now() });
}

export function clearSignInFailures(account) {
  failures.delete(account);
}

const SECRET_FIELDS = ['pin', 'password', 'sessionToken', 'sessions'];

export function withoutSecrets(record) {
  if (!record) return record;
  const safe = { ...record };
  SECRET_FIELDS.forEach(field => delete safe[field]);
  return safe;
}
