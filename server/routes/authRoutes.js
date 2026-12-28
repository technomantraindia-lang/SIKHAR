import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { matchesDriver as matchesDriverRecord, normalizePhone10 } from '../utils/driverMatch.js';
import {
  clearSignInFailures,
  hashSecret,
  isHashedSecret,
  isSignInBlocked,
  issueSession,
  recordSignInFailure,
  verifySecret,
  withoutSecrets
} from '../utils/sessions.js';
import { totalOutstanding } from '../utils/wallet.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const adminDataPath = path.join(__dirname, '../data/admin.json');
const driversDataPath = path.join(__dirname, '../data/drivers.json');
const leasesDataPath = path.join(__dirname, '../data/leases.json');

// Read Admin data from local disk JSON
function getAdminFile() {
  return readJsonFile(adminDataPath);
}

// Read and write Drivers data
function getDriversData() {
  return readJsonFile(driversDataPath, { drivers: [] });
}

function saveDriversData(data) {
  return writeJsonFile(driversDataPath, data);
}


function findDriverByIdentifier(drivers = [], identifier = '', { preferredPin = '' } = {}) {
  const cleanId = String(identifier || '').trim().toLowerCase();
  if (!cleanId) return null;
  const cleanDigits = cleanId.replace(/\D/g, '');
  const targetPhone10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : '';

  const matches = (drivers || []).filter((d) => {
    const emailMatch = d.email && d.email.trim().toLowerCase() === cleanId;
    const driverPhone10 = normalizePhone10(d.phone);
    const phoneMatch = Boolean(targetPhone10 && driverPhone10 && driverPhone10 === targetPhone10);
    return emailMatch || phoneMatch;
  });

  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  const trimmedPin = String(preferredPin || '').trim();
  if (trimmedPin) {
    const pinMatch = matches.find(
      (d) => verifySecret(trimmedPin, d.pin) || verifySecret(trimmedPin, d.password)
    );
    if (pinMatch) return pinMatch;
  }

  const emailExact = matches.find((d) => d.email && d.email.trim().toLowerCase() === cleanId);
  if (emailExact) return emailExact;

  const activated = matches.find((d) => Boolean(d.isRegistered || d.pin || d.password));
  return activated || matches[0];
}


// Helper to look up active lease agreement for a driver
function getDriverLease(driver) {
  const leases = (readJsonFile(leasesDataPath, { leases: [] }).leases || []).filter(l => matchesDriverRecord(driver, l));
  return leases.find(l => l.status === 'Active') || leases[0] || null;
}

// Helper to look up live invoices for a driver from invoices.json
function getDriverInvoices(driver) {
  const invoices = readJsonFile(path.join(__dirname, '../data/invoices.json'), { invoices: [] }).invoices || [];
  return invoices.filter(i => matchesDriverRecord(driver, i));
}

// Build the driver-facing wallet ledger directly from persisted wallet transactions
// (matching Admin Wallet Health 1:1 without injecting duplicate synthetic invoice rows).
function getDriverWalletTransactions(driver) {
  const wallet = driver?.wallet || {};
  const walletSources = [wallet.recentTransactions, wallet.transactionHistory, wallet.transactions]
    .filter(Array.isArray)
    .flat();
  const transactions = [];
  const seenKeys = new Set();

  walletSources.forEach(transaction => {
    if (!transaction) return;
    const key = transaction?.id || `${transaction?.date || ''}|${transaction?.type || ''}|${transaction?.amount || ''}`;
    if (key && seenKeys.has(String(key))) return;
    if (key) seenKeys.add(String(key));
    transactions.push(transaction);
  });

  return transactions;
}

function getSafeDriverProfile(driver, invoices = getDriverInvoices(driver)) {
  const safeProfile = withoutSecrets(driver);
  const transactionHistory = getDriverWalletTransactions(driver);
  const w = safeProfile.wallet || {};

  const driverLeasesAll = (readJsonFile(leasesDataPath, { leases: [] }).leases || []).filter(l => matchesDriverRecord(driver, l));

  const pendingDepositDues = Math.round(
    driverLeasesAll
      .filter(l => l.depositStatus === 'Pending' && Number(l.depositPending ?? l.securityDeposit ?? 0) > 0)
      .reduce((sum, l) => sum + Number(l.depositPending ?? l.securityDeposit ?? 0), 0) * 100
  ) / 100;

  const escrowHeld = Math.round(
    driverLeasesAll.reduce(
      (sum, l) => sum + (l.depositStatus === 'Held in Escrow' ? Number(l.depositPaid ?? l.securityDeposit ?? 0) : Number(l.depositPaid || 0)),
      0
    ) * 100
  ) / 100;

  const outstandingDues = totalOutstanding(w, invoices);

  return {
    ...safeProfile,
    wallet: {
      ...w,
      outstandingDues,
      pendingDepositDues,
      escrowHeld,
      recentTransactions: transactionHistory,
      transactionHistory
    }
  };
}

// Helper to compute inclusive day count from a startDate (YYYY-MM-DD or ISO)
function computeSwapDaysUsed(startDate) {
  if (!startDate) return 1;
  const startStr = String(startDate).slice(0, 10);
  const startMs = Date.parse(`${startStr}T00:00:00+05:30`);
  if (Number.isNaN(startMs)) return 1;
  const nowIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const nowMs = Date.parse(`${nowIst}T00:00:00+05:30`);
  if (Number.isNaN(nowMs)) return 1;
  const diffDays = Math.floor((nowMs - startMs) / 86400000) + 1;
  return Math.max(1, diffDays);
}

// Helper to look up active maintenance/swap escalations for a driver
function getDriverMaintenanceEscalations(driver) {
  try {
    const escPath = path.join(__dirname, '../data/escalations.json');
    const escData = readJsonFile(escPath, { tickets: [] });
    return (escData.tickets || escData.escalations || [])
      .filter((t) => {
        if (t.status === 'Resolved' || t.status === 'Closed') return false;
        return matchesDriverRecord(driver, t) && Boolean(t.maintenanceState?.active || t.swapAssignment?.active || String(t.category || '').toLowerCase().includes('maint') || String(t.category || '').toLowerCase().includes('breakdown'));
      })
      .map((t) => ({
        id: t.id,
        ticketNo: t.ticketNo,
        vehicle: t.vehicle,
        vehicleModel: t.vehicleModel,
        category: t.category,
        priority: t.priority,
        status: t.status,
        maintenanceType: t.maintenanceType || t.maintenanceState?.severity || null,
        maintenanceState: t.maintenanceState || null,
        swapAssignment: t.swapAssignment
          ? {
              ...t.swapAssignment,
              daysUsed: t.swapAssignment.active ? computeSwapDaysUsed(t.swapAssignment.startDate) : Number(t.swapAssignment.daysUsed || 0)
            }
          : null,
        problem: t.problem,
        createdAt: t.createdAt
      }));
  } catch (e) {
    console.warn('Driver escalation lookup warning:', e.message);
    return [];
  }
}

// Helper to look up today's replacement / swapped vehicle for driver
function getDriverTodayVehicle(driver, activeMaintTickets = []) {
  if (!driver) return null;
  const activeSwapTicket = (activeMaintTickets || []).find((t) => t.swapAssignment?.active);

  if (driver.todayVehicle && driver.todayVehicle.registration) {
    const startDate = driver.todayVehicle.startDate || driver.todayVehicle.assignedAt || driver.temporaryAssignment?.startDate;
    return {
      ...driver.todayVehicle,
      daysUsed: driver.todayVehicle.daysUsed || computeSwapDaysUsed(startDate)
    };
  }
  if (driver.temporaryAssignment && driver.temporaryAssignment.status === 'Active') {
    return {
      registration: driver.temporaryAssignment.assignedVehicle?.registration || driver.vehicle?.registration,
      model: driver.temporaryAssignment.assignedVehicle?.model || driver.vehicle?.model,
      type: driver.temporaryAssignment.assignedVehicle?.type || driver.vehicle?.type || 'EV',
      isTemporary: true,
      startDate: driver.temporaryAssignment.startDate,
      endDate: driver.temporaryAssignment.endDate,
      durationDays: driver.temporaryAssignment.durationDays,
      daysUsed: computeSwapDaysUsed(driver.temporaryAssignment.startDate),
      maintenanceSeverity: driver.temporaryAssignment.maintenanceSeverity,
      expectedReturnDate: driver.temporaryAssignment.expectedReturnDate,
      escalationId: driver.temporaryAssignment.escalationId,
      reason: driver.temporaryAssignment.reason || 'Temporary replacement / Duty swap',
      assignedBy: 'Fleet Admin Operations',
      originalVehicle: driver.temporaryAssignment.originalVehicle || driver.vehicle
    };
  }
  if (activeSwapTicket?.swapAssignment?.active) {
    const s = activeSwapTicket.swapAssignment;
    return {
      registration: s.vehicleRegistration,
      model: s.vehicleModel || 'Fleet Vehicle',
      type: s.vehicleType || 'EV',
      isTemporary: true,
      startDate: s.startDate,
      endDate: s.endDate,
      durationDays: s.durationDays,
      daysUsed: s.daysUsed || computeSwapDaysUsed(s.startDate),
      maintenanceSeverity: activeSwapTicket.maintenanceState?.severity || 'Major',
      expectedReturnDate: activeSwapTicket.maintenanceState?.expectedReturnDate || s.endDate,
      escalationId: activeSwapTicket.id,
      reason: `${s.originalVehicle || activeSwapTicket.vehicle} in maintenance. Temporary swap for ${s.durationDays} day(s).`,
      assignedBy: 'Escalation Master',
      originalVehicle: {
        registration: s.originalVehicle || activeSwapTicket.vehicle,
        model: activeSwapTicket.vehicleModel || 'Fleet Vehicle',
        type: 'CNG'
      }
    };
  }
  return null;
}

// =========================================================================
// ADMIN AUTHENTICATION
// =========================================================================

const TOO_MANY_ATTEMPTS = { success: false, message: 'Too many failed attempts. Please wait 10 minutes and try again.' };

// POST /api/auth/login - Strict Admin Only Authentication
router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const account = `admin:${email.trim().toLowerCase()}`;
    if (isSignInBlocked(account)) return res.status(429).json(TOO_MANY_ATTEMPTS);

    const adminFile = getAdminFile();
    const { admin } = adminFile;
    if (admin.email.toLowerCase() !== email.trim().toLowerCase() || !verifySecret(password, admin.password)) {
      recordSignInFailure(account);
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials. Access restricted to authorized personnel.'
      });
    }
    clearSignInFailures(account);

    if (!isHashedSecret(admin.password)) admin.password = hashSecret(password);
    delete admin.sessionToken;
    admin.lastLogin = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const { token, sessions } = issueSession(adminFile.sessions);
    writeJsonFile(adminDataPath, { ...adminFile, admin, sessions });

    return res.json({
      success: true,
      message: 'Admin session authorized.',
      user: { ...withoutSecrets(admin), role: 'admin' },
      token
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal authentication server error.' });
  }
});

// GET /api/auth/me - Verify Current Session
router.get('/me', (req, res) => {
  try {
    return res.json({ success: true, user: { ...withoutSecrets(getAdminFile().admin), role: 'admin' } });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve admin session.' });
  }
});

// POST /api/auth/logout - End the session of this device (admin or driver)
router.post('/logout', (req, res) => {
  const { role, driver, tokenHash } = req.auth;
  const others = sessions => (sessions || []).filter(session => session.tokenHash !== tokenHash);
  if (role === 'admin') {
    const adminFile = getAdminFile();
    writeJsonFile(adminDataPath, { ...adminFile, sessions: others(adminFile.sessions) });
  } else {
    const data = getDriversData();
    const record = data.drivers.find(d => d.id === driver.id && d.phone === driver.phone);
    if (record) {
      record.sessions = others(record.sessions);
      saveDriversData(data);
    }
  }
  return res.json({ success: true, message: 'Signed out.' });
});

// =========================================================================
// DRIVER AUTHENTICATION & ONBOARDING GATE
// =========================================================================

function buildDriverUser(driver) {
  const invoices = getDriverInvoices(driver);
  const activeMaintenanceTickets = getDriverMaintenanceEscalations(driver);
  return {
    ...getSafeDriverProfile(driver, invoices),
    role: 'driver',
    activeLease: getDriverLease(driver),
    invoices,
    todayVehicle: getDriverTodayVehicle(driver, activeMaintenanceTickets),
    activeMaintenanceTickets
  };
}

function isActivated(driver) {
  return Boolean(driver.isRegistered || driver.pin || driver.password);
}

function startDriverSession(data, driver) {
  const { token, sessions } = issueSession(driver.sessions);
  driver.sessions = sessions;
  delete driver.sessionToken;
  driver.lastLogin = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  saveDriversData(data);
  return token;
}

// POST /api/auth/driver/check-email
// Validates whether the driver's email or mobile phone was entered by the Admin in the driver registry
router.post('/driver/check-email', (req, res) => {
  try {
    const { identifier, email } = req.body || {};
    const rawId = identifier || email;
    if (!rawId || !String(rawId).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address or registered mobile number is required to verify driver enrollment.'
      });
    }

    const data = getDriversData();
    const driver = findDriverByIdentifier(data.drivers || [], rawId);

    if (!driver) {
      return res.status(404).json({
        success: false,
        notFound: true,
        message: 'This email or mobile number is not registered in the Sikhar Fleet driver list. Fleet Administrator has not added this driver yet. Please contact fleet management to get enrolled.'
      });
    }

    const alreadyActivated = isActivated(driver);

    return res.json({
      success: true,
      alreadyActivated,
      message: alreadyActivated
        ? 'Your driver account is already activated! Please log in with your Quick PIN or Mobile OTP.'
        : 'Driver profile verified in fleet records.',
      driver: {
        id: driver.id,
        name: driver.name,
        email: driver.email,
        phone: driver.phone,
        status: driver.status,
        isRegistered: alreadyActivated,
        vehicle: driver.vehicle ? {
          registration: driver.vehicle.registration,
          model: driver.vehicle.model
        } : null
      }
    });
  } catch (error) {
    console.error('Driver check-email error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error verifying driver account.' });
  }
});

// POST /api/auth/driver/register
// Sets Quick PIN for an existing driver added by Admin
router.post('/driver/register', (req, res) => {
  try {
    const { identifier, email, pin, password, allowReset = false } = req.body || {};
    const rawId = String(identifier || email || '').trim();
    const userPin = String(pin || password || '').trim();

    if (!rawId) {
      return res.status(400).json({ success: false, message: 'Driver email or mobile number is required.' });
    }
    if (!/^\d{4,6}$/.test(userPin)) {
      return res.status(400).json({ success: false, message: 'Please enter a numeric Quick PIN between 4 and 6 digits.' });
    }

    const data = getDriversData();
    const driver = findDriverByIdentifier(data.drivers || [], rawId);

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: 'This email or mobile number is not registered in the Sikhar Fleet driver list. Please contact fleet management to get enrolled.'
      });
    }

    const alreadyActivated = isActivated(driver);
    if (alreadyActivated && process.env.DRIVER_SELF_PIN_RESET === 'false' && allowReset) {
      return res.status(403).json({
        success: false,
        alreadyActivated: true,
        message: 'Please contact the fleet office to reset your PIN.'
      });
    }
    if (alreadyActivated && !allowReset) {
      return res.status(409).json({
        success: false,
        alreadyActivated: true,
        message: 'This driver account is already activated! Please log in with your Quick PIN or Mobile OTP.'
      });
    }

    // Set PIN and mark registered. A new PIN ends the older sessions.
    if (driver.email) driver.email = String(driver.email).trim().toLowerCase();
    driver.pin = hashSecret(userPin);
    delete driver.password;
    driver.sessions = [];
    driver.isRegistered = true;
    driver.registeredAt = driver.registeredAt || new Date().toISOString();
    const token = startDriverSession(data, driver);

    return res.json({
      success: true,
      message: 'Driver account activated and Quick PIN created successfully!',
      user: buildDriverUser(driver),
      token
    });
  } catch (error) {
    console.error('Driver register error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error registering driver.' });
  }
});

// POST /api/auth/driver/login
// Supports Quick PIN and Mobile OTP
router.post('/driver/login', (req, res) => {
  try {
    const { identifier, pin, otp, loginType = 'pin' } = req.body || {};
    const cleanId = String(identifier || '').trim();

    if (!cleanId) {
      return res.status(400).json({ success: false, message: 'Registered email or mobile phone is required.' });
    }
    const account = `driver:${cleanId.toLowerCase()}`;
    if (isSignInBlocked(account)) return res.status(429).json(TOO_MANY_ATTEMPTS);

    const data = getDriversData();
    const driver = findDriverByIdentifier(data.drivers || [], cleanId, { preferredPin: loginType === 'pin' ? pin : '' });

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: 'This account was not found in the Sikhar Fleet driver registry. Please verify your registered email or phone with your fleet administrator.'
      });
    }

    if (loginType === 'otp') {
      // There is no SMS service yet, so this is a demonstration code. DRIVER_DEMO_OTP=false turns it off.
      if (process.env.DRIVER_DEMO_OTP === 'false') {
        return res.status(403).json({ success: false, message: 'Mobile OTP is not available yet. Please sign in with your Quick PIN.' });
      }
      if (!['123456', '000000'].includes(String(otp || '').trim())) {
        recordSignInFailure(account);
        return res.status(401).json({
          success: false,
          message: 'Invalid Mobile OTP. Enter demo verification OTP 123456 to continue.'
        });
      }
    } else if (loginType === 'pin') {
      const cleanPin = String(pin ?? '').trim();

      if (!driver.pin && !driver.password) {
        return res.status(400).json({
          success: false,
          needsRegistration: true,
          message: 'Quick PIN is not yet set for this driver account. Please switch to "Register / Activate Account" to create your PIN.'
        });
      }

      if (!verifySecret(cleanPin, driver.pin) && !verifySecret(cleanPin, driver.password)) {
        recordSignInFailure(account);
        return res.status(401).json({
          success: false,
          message: 'Invalid Quick PIN. Please check your 4 to 6 digit PIN or use "Forgot / Set PIN?" to reset it.'
        });
      }
      if (!isHashedSecret(driver.pin)) driver.pin = hashSecret(cleanPin);
      delete driver.password;
    } else {
      return res.status(400).json({ success: false, message: 'Please sign in with your Quick PIN or Mobile OTP.' });
    }
    clearSignInFailures(account);

    const token = startDriverSession(data, driver);

    return res.json({
      success: true,
      message: 'Driver logged in successfully.',
      user: buildDriverUser(driver),
      token
    });
  } catch (error) {
    console.error('Driver login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error during driver login.' });
  }
});

// GET /api/auth/driver/me
router.get('/driver/me', (req, res) => {
  try {
    // An admin session has no driver of its own.
    const signedIn = req.auth?.driver;
    if (!signedIn) {
      return res.status(401).json({ success: false, message: 'Driver session expired or invalid.' });
    }
    return res.json({ success: true, user: buildDriverUser(signedIn) });
  } catch (error) {
    console.error('Driver profile error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve driver profile.' });
  }
});

export default router;
