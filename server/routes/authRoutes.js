import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const adminDataPath = path.join(__dirname, '../data/admin.json');
const driversDataPath = path.join(__dirname, '../data/drivers.json');
const leasesDataPath = path.join(__dirname, '../data/leases.json');

// Read Admin data from local disk JSON
function getAdminData() {
  const raw = fs.readFileSync(adminDataPath, 'utf-8');
  return JSON.parse(raw).admin;
}

// Read and write Drivers data
function getDriversData() {
  try {
    const raw = fs.readFileSync(driversDataPath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Failed reading drivers data:', err);
    return { drivers: [] };
  }
}

function saveDriversData(data) {
  try {
    fs.writeFileSync(driversDataPath, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed writing drivers data:', err);
    return false;
  }
}

function normalizePhone10(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-10);
}

// Match driver records using the same phone-first rule as Admin Wallet Health
// so reused driver IDs never leak another phone holder's leases or invoices.
function matchesDriverRecord(driver, rec) {
  if (!driver || !rec) return false;
  const dPhone = normalizePhone10(driver.phone);
  const rPhone = normalizePhone10(rec.driverPhone || rec.customerPhone || rec.phone);
  if (dPhone && rPhone) {
    return dPhone === rPhone;
  }
  if (rec.driverId && driver.id && String(rec.driverId).toLowerCase() === String(driver.id).toLowerCase()) {
    return true;
  }
  if (rec.customerId && driver.id && String(rec.customerId).toLowerCase() === String(driver.id).toLowerCase()) {
    return true;
  }
  const dName = String(driver.name || '').trim().toLowerCase();
  const rName = String(rec.driverName || rec.customerName || rec.name || '').trim().toLowerCase();
  return Boolean(dName && rName && dName === rName);
}

// Helper to look up active lease agreement for a driver
function getDriverLease(driver) {
  try {
    if (fs.existsSync(leasesDataPath)) {
      const leaseData = JSON.parse(fs.readFileSync(leasesDataPath, 'utf8'));
      const activeLease = (leaseData.leases || []).find(l => matchesDriverRecord(driver, l));
      return activeLease || null;
    }
  } catch (e) {
    console.warn('Lease lookup warning:', e.message);
  }
  return null;
}

// Helper to look up live invoices for a driver from invoices.json
function getDriverInvoices(driver) {
  try {
    const invPath = path.join(__dirname, '../data/invoices.json');
    if (fs.existsSync(invPath)) {
      const invData = JSON.parse(fs.readFileSync(invPath, 'utf8'));
      const list = invData.invoices || [];
      return list.filter(i => matchesDriverRecord(driver, i));
    }
  } catch (e) {
    console.warn('Invoices lookup warning:', e.message);
  }
  return [];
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
  const { pin: _, password: __, ...safeProfile } = driver;
  const transactionHistory = getDriverWalletTransactions(driver);
  const w = safeProfile.wallet || {};
  const spendable = Number(w.spendableBalance || 0);

  let driverLeasesAll = [];
  try {
    if (fs.existsSync(leasesDataPath)) {
      const leaseData = JSON.parse(fs.readFileSync(leasesDataPath, 'utf8'));
      driverLeasesAll = (leaseData.leases || []).filter(l => matchesDriverRecord(driver, l));
    }
  } catch (e) {
    console.warn('Safe profile lease lookup warning:', e.message);
  }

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

  const pendingLeaseIdsInWallet = new Set(
    (Array.isArray(w.pendingLeases) ? w.pendingLeases : [])
      .map(p => p.leaseId || p.leaseNumber)
      .filter(Boolean)
  );
  const uncountedInvoiceDues = (invoices || [])
    .filter(inv => {
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid || 0);
      const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, total - paid));
      if (inv.status === 'Paid' || inv.status === 'Waived' || due <= 0) return false;
      return !(inv.leaseId && pendingLeaseIdsInWallet.has(inv.leaseId)) && !(inv.leaseNumber && pendingLeaseIdsInWallet.has(inv.leaseNumber));
    })
    .reduce((sum, inv) => {
      const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
      return sum + due;
    }, 0);

  const walletDues = Math.max(
    Number(w.outstandingDues || 0),
    Number(w.pendingLeaseDues || 0),
    spendable < 0 ? Math.abs(spendable) : 0
  );
  const outstandingDues = Math.round((walletDues + uncountedInvoiceDues) * 100) / 100;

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

// Helper to look up today's replacement / swapped vehicle for driver
function getDriverTodayVehicle(driver) {
  if (!driver) return null;
  if (driver.todayVehicle && driver.todayVehicle.registration) {
    return driver.todayVehicle;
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
      reason: driver.temporaryAssignment.reason || 'Temporary replacement / Duty swap',
      assignedBy: 'Fleet Admin Operations',
      originalVehicle: driver.temporaryAssignment.originalVehicle || driver.vehicle
    };
  }
  return null;
}

// =========================================================================
// ADMIN AUTHENTICATION
// =========================================================================

// POST /api/auth/login - Strict Admin Only Authentication
router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const admin = getAdminData();
    if (admin.email.toLowerCase() !== email.trim().toLowerCase() || admin.password !== password) {
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials. Access restricted to authorized personnel.'
      });
    }

    // Update last login timestamp in local disk file
    admin.lastLogin = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    fs.writeFileSync(adminDataPath, JSON.stringify({ admin }, null, 2));

    // Return authenticated session (strip password)
    const { password: _, ...adminProfile } = admin;
    return res.json({
      success: true,
      message: 'Admin session authorized.',
      user: {
        ...adminProfile,
        role: 'admin'
      },
      token: admin.sessionToken
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal authentication server error.' });
  }
});

// GET /api/auth/me - Verify Current Session
router.get('/me', (req, res) => {
  try {
    const admin = getAdminData();
    const { password: _, ...adminProfile } = admin;
    return res.json({
      success: true,
      user: {
        ...adminProfile,
        role: 'admin'
      }
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to retrieve admin session.' });
  }
});

// =========================================================================
// DRIVER AUTHENTICATION & ONBOARDING GATE
// =========================================================================

// POST /api/auth/driver/check-email
// Validates whether the driver's email was entered by the Admin in the driver registry
router.post('/driver/check-email', (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required to verify driver enrollment.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const data = getDriversData();
    const driver = (data.drivers || []).find(d => 
      (d.email && d.email.trim().toLowerCase() === cleanEmail)
    );

    if (!driver) {
      return res.status(404).json({
        success: false,
        notFound: true,
        message: 'This email is not registered in the Sikhar Fleet driver list. Fleet Administrator has not added this email. Please contact fleet management to get enrolled.'
      });
    }

    return res.json({
      success: true,
      message: 'Driver profile verified in fleet records.',
      driver: {
        id: driver.id,
        name: driver.name,
        email: driver.email,
        phone: driver.phone,
        status: driver.status,
        isRegistered: Boolean(driver.pin || driver.password),
        vehicle: driver.vehicle ? {
          registration: driver.vehicle.registration,
          model: driver.vehicle.model
        } : null
      }
    });
  } catch (error) {
    console.error('Driver check-email error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error verifying driver email.' });
  }
});

// POST /api/auth/driver/register
// Sets Quick PIN for an existing driver added by Admin
router.post('/driver/register', (req, res) => {
  try {
    const { email, pin, password } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    const userPin = (pin || password || '').trim();

    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'Driver email is required.' });
    }
    if (!userPin || userPin.length < 4) {
      return res.status(400).json({ success: false, message: 'Please set a secure 4 to 6 digit Quick PIN.' });
    }

    const data = getDriversData();
    const driver = (data.drivers || []).find(d => 
      (d.email && d.email.trim().toLowerCase() === cleanEmail)
    );

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: 'This email is not registered in the Sikhar Fleet driver list. Fleet Administrator has not added this email. Please contact fleet management to get enrolled.'
      });
    }

    // Set PIN and mark registered
    driver.pin = userPin;
    driver.password = userPin;
    driver.isRegistered = true;
    driver.registeredAt = new Date().toISOString();
    const sessionToken = `drv_token_${driver.id}_${Date.now()}`;
    driver.sessionToken = sessionToken;
    driver.lastLogin = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    saveDriversData(data);

    const activeLease = getDriverLease(driver);
    const invoices = getDriverInvoices(driver);
    const todayVehicle = getDriverTodayVehicle(driver);
    const safeProfile = getSafeDriverProfile(driver, invoices);

    return res.json({
      success: true,
      message: 'Driver account activated and Quick PIN created successfully!',
      user: {
        ...safeProfile,
        role: 'driver',
        activeLease,
        invoices,
        todayVehicle
      },
      token: sessionToken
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
    const { identifier, pin, otp, loginType = 'pin' } = req.body;
    const cleanId = (identifier || '').trim().toLowerCase();

    if (!cleanId) {
      return res.status(400).json({ success: false, message: 'Registered email or mobile phone is required.' });
    }

    const data = getDriversData();
    const cleanDigits = cleanId.replace(/\D/g, '');
    const driver = (data.drivers || []).find(d => {
      const emailMatch = d.email && d.email.trim().toLowerCase() === cleanId;
      const phoneClean = (d.phone || '').replace(/\D/g, '');
      const phoneMatch = cleanDigits.length >= 10 && phoneClean.includes(cleanDigits.slice(-10));
      return emailMatch || phoneMatch;
    });

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: 'This account was not found in the Sikhar Fleet driver registry. Please verify your registered email or phone with your fleet administrator.'
      });
    }

    if (loginType === 'pin') {
      if (!driver.pin && !driver.password) {
        return res.status(400).json({
          success: false,
          needsRegistration: true,
          message: 'Quick PIN is not yet set for this driver account. Please switch to the "Register / Set PIN" tab to activate your portal access.'
        });
      }

      if (String(driver.pin) !== String(pin).trim() && String(driver.password) !== String(pin).trim()) {
        return res.status(401).json({
          success: false,
          message: 'Invalid Quick PIN. Please check your PIN and try again.'
        });
      }
    } else if (loginType === 'otp') {
      // Validate OTP: accept standard demo test OTP 123456 or 000000
      if (!otp || (String(otp).trim() !== '123456' && String(otp).trim() !== '000000')) {
        return res.status(401).json({
          success: false,
          message: 'Invalid Mobile OTP. Enter demo verification OTP 123456 to continue.'
        });
      }
    }

    const sessionToken = `drv_token_${driver.id}_${Date.now()}`;
    driver.sessionToken = sessionToken;
    driver.lastLogin = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    saveDriversData(data);

    const activeLease = getDriverLease(driver);
    const invoices = getDriverInvoices(driver);
    const todayVehicle = getDriverTodayVehicle(driver);
    const safeProfile = getSafeDriverProfile(driver, invoices);

    return res.json({
      success: true,
      message: 'Driver logged in successfully.',
      user: {
        ...safeProfile,
        role: 'driver',
        activeLease,
        invoices,
        todayVehicle
      },
      token: sessionToken
    });
  } catch (error) {
    console.error('Driver login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error during driver login.' });
  }
});

// GET /api/auth/driver/me
router.get('/driver/me', (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : req.query.token;
    const driverId = req.query.id;

    const data = getDriversData();
    let driver = null;
    if (token) {
      driver = (data.drivers || []).find(d => d.sessionToken === token);
    }
    if (!driver && driverId) {
      driver = (data.drivers || []).find(d => d.id === driverId);
    }

    if (!driver) {
      return res.status(401).json({ success: false, message: 'Driver session expired or invalid.' });
    }

    const activeLease = getDriverLease(driver);
    const invoices = getDriverInvoices(driver);
    const todayVehicle = getDriverTodayVehicle(driver);
    const safeProfile = getSafeDriverProfile(driver, invoices);
    return res.json({
      success: true,
      user: {
        ...safeProfile,
        role: 'driver',
        activeLease,
        invoices,
        todayVehicle
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve driver profile.' });
  }
});

export default router;
