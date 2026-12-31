// API Client interacting with Node.js Express backend (http://localhost:5000 via proxy /api)

const API_BASE = '/api';
export const SESSION_EXPIRED_EVENT = 'sikhar:session-expired';

// A remembered session is kept in localStorage, otherwise it ends with the browser tab.
function clearSession(role) {
  [localStorage, sessionStorage].forEach(storage => {
    storage.removeItem(`sikhar_${role}_token`);
    storage.removeItem(`sikhar_${role}_user`);
  });
}

function storeSession(role, { token, user }, remember) {
  if (!token) return;
  clearSession('admin');
  clearSession('driver');
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem(`sikhar_${role}_token`, token);
  storage.setItem(`sikhar_${role}_user`, JSON.stringify(user));
}

function readSession(role) {
  for (const storage of [sessionStorage, localStorage]) {
    const token = storage.getItem(`sikhar_${role}_token`);
    if (!token) continue;
    try {
      const user = JSON.parse(storage.getItem(`sikhar_${role}_user`));
      if (user) return { token, user, storage };
    } catch {
      // An unreadable entry counts as signed out.
    }
  }
  return { token: '', user: null, storage: null };
}

function updateSessionUser(role, user) {
  readSession(role).storage?.setItem(`sikhar_${role}_user`, JSON.stringify(user));
}

// Every request goes through here: it adds the session and handles an expired one.
async function apiFetch(url, options = {}) {
  const token = readSession('driver').token || readSession('admin').token;
  const headers = { ...options.headers };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-Sikhar-Session'] = token;
  }
  const response = await fetch(url, { ...options, headers });

  if (!(response.headers.get('content-type') || '').includes('json')) {
    throw new Error('The server is not available right now. Please try again in a moment.');
  }
  if (response.status === 401 && token) {
    const body = await response.clone().json().catch(() => ({}));
    if (body.code === 'SESSION_REQUIRED') {
      clearSession('admin');
      clearSession('driver');
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
  }
  return response;
}

function endSession(role) {
  const { token } = readSession(role);
  clearSession(role);
  if (!token) return;
  // Signing out must work offline too, so the server is only informed.
  fetch(`${API_BASE}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Sikhar-Session': token } })
    .catch(() => {});
}

export async function fetchAdminOptionsApi(group) {
  const response = await apiFetch(`${API_BASE}/options?group=${encodeURIComponent(group)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Failed to load dropdown options.');
  return data.data || [];
}

export async function createAdminOptionApi(group, value) {
  const response = await apiFetch(`${API_BASE}/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ group, value, label: value })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Failed to save the new dropdown option.');
  return data.data;
}

export async function loginAdminApi(email, password, rememberMe = true) {
  const response = await apiFetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, password })
  });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Authentication rejected by security gateway.');
    }

    storeSession('admin', data, rememberMe);
    return data;
}

// =========================================================================
// DRIVER AUTHENTICATION & PORTAL API CLIENT
// =========================================================================

export async function checkDriverEmailApi(identifier) {
  const clean = String(identifier || '').trim();
  const response = await apiFetch(`${API_BASE}/auth/driver/check-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: clean, email: clean.toLowerCase() })
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Driver enrollment verification failed.');
  }
  return data;
}

export async function registerDriverApi(identifier, password, rememberMe = true) {
  const clean = String(identifier || '').trim();
  const response = await apiFetch(`${API_BASE}/auth/driver/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: clean,
      email: clean.toLowerCase(),
      password
    })
  });
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.message || 'Driver registration could not be completed.');
    err.alreadyActivated = Boolean(data.alreadyActivated);
    throw err;
  }
  storeSession('driver', data, rememberMe);
  return data;
}

export async function loginDriverApi({ identifier, password, rememberMe = true }) {
  const response = await apiFetch(`${API_BASE}/auth/driver/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: identifier.trim(), password })
  });
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.message || 'Driver login rejected.');
    err.needsRegistration = data.needsRegistration;
    throw err;
  }
  storeSession('driver', data, rememberMe);
  return data;
}

export function getCachedDriverUser() {
  return readSession('driver').user;
}

export function logoutDriverApi() {
  endSession('driver');
}

export async function fetchDriverProfileApi() {
  const response = await apiFetch(`${API_BASE}/auth/driver/me`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Failed to fetch driver profile.');
  if (data.user) updateSessionUser('driver', data.user);
  return data.user;
}

export async function fetchDashboardApi() {
  try {
    const response = await apiFetch(`${API_BASE}/dashboard`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve dashboard metrics.');
    }
    return data.data;
  } catch (err) {
    console.warn('Backend fetch failed, attempting cached local metrics:', err);
    // Return cached if network is interrupted
    const cached = localStorage.getItem('sikhar_cached_dashboard');
    if (cached) return JSON.parse(cached);
    throw err;
  }
}

export async function fetchDashboardStatusApi() {
  const response = await apiFetch(`${API_BASE}/dashboard/status`);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to retrieve fleet status.');
  }
  return data.data;
}

export async function fetchFinanceReportApi(reportType = 'pnl', period = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/finance/reports/${encodeURIComponent(reportType)}`);
    if (period.from) url.searchParams.set('from', period.from);
    if (period.to) url.searchParams.set('to', period.to);

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to build finance report.');
    }
    return data.data;
  } catch (err) {
    console.error('Finance report API error:', err);
    throw err;
  }
}

export async function fetchReceivablesApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/finance/receivables`);
    if (filters.search) url.searchParams.set('search', filters.search);
    if (filters.status && filters.status !== 'all') url.searchParams.set('status', filters.status);
    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to retrieve accounts receivable.');
    return data.data;
  } catch (err) {
    console.error('Accounts receivable API error:', err);
    throw err;
  }
}

export async function fetchCustomerSoaApi(customerKey) {
  try {
    const response = await apiFetch(`${API_BASE}/finance/customer-soa/${encodeURIComponent(customerKey)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to retrieve customer statement.');
    return data.data;
  } catch (err) {
    console.error('Customer SOA API error:', err);
    throw err;
  }
}

export async function fetchPayablesApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/finance/payables`);
    if (filters.search) url.searchParams.set('search', filters.search);
    if (filters.status && filters.status !== 'all') url.searchParams.set('status', filters.status);
    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to retrieve accounts payable.');
    return data.data;
  } catch (err) {
    console.error('Accounts payable API error:', err);
    throw err;
  }
}

export async function fetchAssetFinancingApi(period = 'month') {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/finance/asset-financing`);
    url.searchParams.set('period', period);
    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to retrieve asset financing.');
    return data.data;
  } catch (err) {
    console.error('Asset financing API error:', err);
    throw err;
  }
}

export async function fetchFleetTowerApi(filterStatus = 'all', searchQuery = '', extraFilters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/fleet`);
    if (filterStatus && filterStatus !== 'all') url.searchParams.append('status', filterStatus);
    if (searchQuery) url.searchParams.append('search', searchQuery);
    if (extraFilters.vehicleType && extraFilters.vehicleType !== 'all') {
      url.searchParams.append('vehicleType', extraFilters.vehicleType);
    }
    if (extraFilters.location && extraFilters.location !== 'all') {
      url.searchParams.append('location', extraFilters.location);
    }

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve fleet tower data.');
    }
    return data.data;
  } catch (err) {
    console.error('Fleet API fetch error:', err);
    throw err;
  }
}

export async function fetchVehicleDetailApi(vehicleId) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/${encodeURIComponent(vehicleId)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch vehicle detail.');
    }
    return data.vehicle;
  } catch (err) {
    console.error('Vehicle detail API error:', err);
    throw err;
  }
}

export async function executeVehicleActionApi(vehicleId, actionType, payload = {}) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/${encodeURIComponent(vehicleId)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionType, payload })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to execute vehicle action.');
    }
    return data;
  } catch (err) {
    console.error('Vehicle action error:', err);
    throw err;
  }
}

export async function createVehicleApi(vehicleData) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(vehicleData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to onboard vehicle asset.');
    }
    return data;
  } catch (err) {
    console.error('Create vehicle API error:', err);
    throw err;
  }
}

export async function updateVehicleApi(vehicleId, vehicleData) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/${encodeURIComponent(vehicleId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(vehicleData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update vehicle asset.');
    }
    return data;
  } catch (err) {
    console.error('Update vehicle API error:', err);
    throw err;
  }
}

export async function updateVehicleStatusApi(vehicleId, status, reason = '', driver = undefined, nextAction = '') {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/${encodeURIComponent(vehicleId)}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reason, driver, nextAction })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update vehicle status.');
    }
    return data;
  } catch (err) {
    console.error('Update vehicle status API error:', err);
    throw err;
  }
}

export async function deleteVehicleApi(vehicleId) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/${encodeURIComponent(vehicleId)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to delete vehicle asset.');
    }
    return data;
  } catch (err) {
    console.error('Delete vehicle API error:', err);
    throw err;
  }
}

export async function fetchVehicleCategoriesApi() {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/categories`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch vehicle categories.');
    }
    return data.categories || [];
  } catch (err) {
    console.error('Fetch vehicle categories API error:', err);
    throw err;
  }
}

export async function createVehicleCategoryApi(categoryData) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(categoryData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to create vehicle category.');
    }
    return data;
  } catch (err) {
    console.error('Create vehicle category API error:', err);
    throw err;
  }
}

export async function updateVehicleCategoryApi(categoryId, categoryData) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/categories/${encodeURIComponent(categoryId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(categoryData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update vehicle category.');
    }
    return data;
  } catch (err) {
    console.error('Update vehicle category API error:', err);
    throw err;
  }
}

export async function createVehiclesBulkApi(bulkData) {
  try {
    const response = await apiFetch(`${API_BASE}/fleet/vehicles/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bulkData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to add vehicles.');
    }
    return data;
  } catch (err) {
    console.error('Bulk create vehicles API error:', err);
    throw err;
  }
}


// ========================================================
// DRIVER CONTROL TOWER APIS
// ========================================================

export async function fetchDriversApi(status = 'all', wallet = 'all', search = '') {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/drivers`);
    if (status && status !== 'all') url.searchParams.append('status', status);
    if (wallet && wallet !== 'all') url.searchParams.append('wallet', wallet);
    if (search && search.trim() !== '') url.searchParams.append('search', search.trim());

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve driver registry.');
    }
    return data.data;
  } catch (err) {
    console.error('Driver API error:', err);
    throw err;
  }
}

export async function fetchDriverByIdApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch driver profile.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch driver profile error:', err);
    throw err;
  }
}

export async function updateDriverApi(id, driverData) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(driverData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update driver profile.');
    }
    return data;
  } catch (err) {
    console.error('Update driver profile error:', err);
    throw err;
  }
}

export async function updateDriverStatusApi(id, status, reason = '') {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reason })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update driver status.');
    }
    return data;
  } catch (err) {
    console.error('Update driver status error:', err);
    throw err;
  }
}

export async function resetDriverLoginApi(id) {
  const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}/reset-login`, { method: 'POST' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Failed to reset the driver password.');
  return data;
}

export async function topupDriverWalletApi(id, amount, method = 'Admin Credit Voucher', reference = '') {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}/wallet/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, method, reference })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to credit driver wallet.');
    }
    return data;
  } catch (err) {
    console.error('Topup wallet error:', err);
    throw err;
  }
}

export async function topupDriverWalletRazorpayDemoApi(
  id,
  { amount, paymentMode = 'UPI', upiId = '', razorpayPaymentId = '' } = {}
) {
  try {
    const payload = { amount: Number(amount), paymentMode };
    if (upiId && String(upiId).trim()) {
      payload.upiId = String(upiId).trim();
    }
    if (razorpayPaymentId) {
      payload.razorpayPaymentId = razorpayPaymentId;
    }
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}/wallet/topup-razorpay-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to add money to wallet.');
    }
    return data;
  } catch (err) {
    console.error('Driver wallet Razorpay demo topup error:', err);
    throw err;
  }
}

export async function deductDriverWalletApi(id, { amount, category = 'Lease / Rental Charge', reason = '', reference = '', invoiceId = '' }) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}/wallet/deduct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, category, reason, reference, invoiceId })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to deduct from driver wallet.');
    }
    return data;
  } catch (err) {
    console.error('Deduct wallet error:', err);
    throw err;
  }
}

export async function fetchWalletHealthApi(status = 'all', search = '') {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/drivers/wallet-health`);
    if (status && status !== 'all') url.searchParams.append('status', status);
    if (search && search.trim() !== '') url.searchParams.append('search', search.trim());

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve wallet health metrics.');
    }
    return data.data;
  } catch (err) {
    console.error('Wallet health API fetch error:', err);
    throw err;
  }
}

export async function onboardDriverApi(driverPayload) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(driverPayload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to onboard driver.');
    }
    return data;
  } catch (err) {
    console.error('Onboard driver error:', err);
    throw err;
  }
}

export async function deleteDriverApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to delete driver.');
    }
    return data;
  } catch (err) {
    console.error('Delete driver error:', err);
    throw err;
  }
}

export async function assignDriverVehicleApi(driverId, vehicleRegistration, vehicleModel = 'WagonR H3 CNG', vehicleType = 'CNG') {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/vehicle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehicleRegistration, vehicleModel, vehicleType })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update vehicle assignment.');
    }
    return data;
  } catch (err) {
    console.error('Assign vehicle error:', err);
    throw err;
  }
}

export async function assignTodayVehicleApi(driverId, vehicleRegistration, vehicleModel = 'TATA TIGOR EV XPRESS T', vehicleType = 'EV', reason = 'Daily replacement vehicle allocated by Fleet Admin', durationDays = 1) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/today-vehicle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehicleRegistration, vehicleModel, vehicleType, reason, durationDays })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || "Failed to update today's vehicle assignment.");
    }
    return data;
  } catch (err) {
    console.error('Assign today vehicle error:', err);
    throw err;
  }
}

export async function fetchDriverInvoicesApi(driverId, driverPhone) {
  try {
    const params = new URLSearchParams();
    if (driverId) params.append('driverId', driverId);
    if (driverPhone) params.append('driverPhone', driverPhone);
    const response = await apiFetch(`${API_BASE}/rentals/invoices?${params.toString()}`);
    const data = await response.json();
    if (data.success && data.data) {
      return data.data.invoices || [];
    }
    return [];
  } catch (err) {
    console.error('Fetch driver invoices error:', err);
    return [];
  }
}

export async function updateDriverLeaseApi(driverId, assigned, deal = null) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/lease`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigned, deal })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update lease assignment.');
    }
    return data;
  } catch (err) {
    console.error('Update driver lease error:', err);
    throw err;
  }
}

export async function requestDriverLeaveApi(driverId, reason = 'Family Leave', days = 1) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, days })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to request driver leave.');
    }
    return data;
  } catch (err) {
    console.error('Request leave error:', err);
    throw err;
  }
}

export async function amendDriverDealApi(driverId, dealData) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/deal`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dealData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to amend commercial deal.');
    }
    return data;
  } catch (err) {
    console.error('Amend deal error:', err);
    throw err;
  }
}

// ========================================================
// DRIVER MULTI-DOCUMENT MANAGEMENT APIS (Admin Authority)
// ========================================================

export async function fetchDriverDocumentsApi(driverId) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/documents`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve driver documents.');
    }
    return data;
  } catch (err) {
    console.error('Fetch driver documents error:', err);
    throw err;
  }
}

export async function addDriverDocumentApi(driverId, docPayload) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(docPayload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to add driver document.');
    }
    return data;
  } catch (err) {
    console.error('Add driver document error:', err);
    throw err;
  }
}

export async function updateDriverDocumentApi(driverId, docId, updates) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/documents/${encodeURIComponent(docId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to update driver document.');
    }
    return data;
  } catch (err) {
    console.error('Update driver document error:', err);
    throw err;
  }
}

export async function deleteDriverDocumentApi(driverId, docId) {
  try {
    const response = await apiFetch(`${API_BASE}/drivers/${encodeURIComponent(driverId)}/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE'
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to delete driver document.');
    }
    return data;
  } catch (err) {
    console.error('Delete driver document error:', err);
    throw err;
  }
}

// ========================================================
// DRIVER-VEHICLE ASSIGNMENT & SWAP APIS
// ========================================================

export async function fetchAssignmentsApi() {
  try {
    const response = await apiFetch(`${API_BASE}/assignments`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve assignment records.');
    }
    return data;
  } catch (err) {
    console.error('Fetch assignments error:', err);
    throw err;
  }
}

export async function createAssignmentApi(payload) {
  try {
    const response = await apiFetch(`${API_BASE}/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to assign vehicle.');
    }
    return data;
  } catch (err) {
    console.error('Create assignment error:', err);
    throw err;
  }
}

export async function revertAssignmentApi(assignmentId, returnOdometer = '', returnNotes = '') {
  try {
    const response = await apiFetch(`${API_BASE}/assignments/${encodeURIComponent(assignmentId)}/revert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnOdometer, returnNotes })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to revert assignment.');
    }
    return data;
  } catch (err) {
    console.error('Revert assignment error:', err);
    throw err;
  }
}

export async function extendAssignmentApi(assignmentId, additionalDays = 1, newEndDate = '', extendReason = '') {
  try {
    const response = await apiFetch(`${API_BASE}/assignments/${encodeURIComponent(assignmentId)}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ additionalDays, newEndDate, extendReason })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to extend assignment.');
    }
    return data;
  } catch (err) {
    console.error('Extend assignment error:', err);
    throw err;
  }
}

export function getCachedAdminUser() {
  return readSession('admin').user;
}

export function logoutAdminApi() {
  endSession('admin');
}

// =========================================================================
// RENTALS & COLLECTIONS API CLIENT (Bookings, Leases & Invoices)
// =========================================================================

export async function fetchLeasesApi(status = 'all', dealType = 'all', search = '') {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/rentals/leases`);
    if (status && status !== 'all') url.searchParams.append('status', status);
    if (dealType && dealType !== 'all') url.searchParams.append('dealType', dealType);
    if (search) url.searchParams.append('search', search);

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve lease agreements.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch leases error:', err);
    throw err;
  }
}

export async function fetchLeaseDetailApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch lease details.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch lease detail error:', err);
    throw err;
  }
}

export async function createLeaseApi(payload) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to create lease agreement.');
    }
    return data;
  } catch (err) {
    console.error('Create lease error:', err);
    throw err;
  }
}

export async function signLeaseAgreementApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(id)}/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to sign agreement.');
    }
    return data;
  } catch (err) {
    console.error('Sign lease error:', err);
    throw err;
  }
}

export async function confirmLeaseDepositApi(id, amount, reference) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(id)}/deposit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, reference })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to confirm deposit.');
    }
    return data;
  } catch (err) {
    console.error('Confirm deposit error:', err);
    throw err;
  }
}

export async function activateLeaseApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to activate lease.');
    }
    return data;
  } catch (err) {
    console.error('Activate lease error:', err);
    throw err;
  }
}

export async function endLeaseApi(id, reason = 'Ended by Administrator') {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to end lease.');
    }
    return data;
  } catch (err) {
    console.error('End lease error:', err);
    throw err;
  }
}

export async function fetchInvoicesApi(status = 'all', search = '') {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/rentals/invoices`);
    if (status && status !== 'all') url.searchParams.append('status', status);
    if (search) url.searchParams.append('search', search);

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve rental invoices.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch invoices error:', err);
    throw err;
  }
}

export async function createInvoiceApi(payload) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to generate invoice.');
    }
    return data;
  } catch (err) {
    console.error('Create invoice error:', err);
    throw err;
  }
}

export async function payInvoiceWalletApi(id, amount = null) {
  try {
    const payload = {};
    if (amount !== null && amount !== undefined && amount !== '') {
      payload.amount = Number(amount);
    }
    const response = await apiFetch(`${API_BASE}/rentals/invoices/${encodeURIComponent(id)}/pay-wallet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to process wallet payment.');
    }
    return data;
  } catch (err) {
    console.error('Pay invoice via wallet error:', err);
    throw err;
  }
}

export async function payInvoiceDirectApi(id, paymentMethod = 'UPI', reference = '', amount = null) {
  try {
    const payload = { paymentMethod, reference };
    if (amount !== null && amount !== undefined && amount !== '') {
      payload.amount = Number(amount);
    }
    const response = await apiFetch(`${API_BASE}/rentals/invoices/${encodeURIComponent(id)}/pay-direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to record direct payment.');
    }
    return data;
  } catch (err) {
    console.error('Pay invoice direct error:', err);
    throw err;
  }
}

export async function waiveInvoiceApi(id, reason = '') {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/invoices/${encodeURIComponent(id)}/waive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to waive invoice.');
    }
    return data;
  } catch (err) {
    console.error('Waive invoice error:', err);
    throw err;
  }
}

export async function payInvoiceRazorpayDemoApi(id, { amount = null, paymentMode = 'UPI', razorpayPaymentId = '' } = {}) {
  try {
    const payload = { paymentMode };
    if (amount !== null && amount !== undefined && amount !== '') {
      payload.amount = Number(amount);
    }
    if (razorpayPaymentId) {
      payload.razorpayPaymentId = razorpayPaymentId;
    }
    const response = await apiFetch(`${API_BASE}/rentals/invoices/${encodeURIComponent(id)}/pay-razorpay-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to complete Razorpay demo payment.');
    }
    return data;
  } catch (err) {
    console.error('Pay invoice Razorpay demo error:', err);
    throw err;
  }
}

export async function fetchRapidoSharingApi(date = '') {
  try {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const response = await apiFetch(`${API_BASE}/rentals/rapido-sharing${qs}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch Rapido sharing data.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch Rapido sharing error:', err);
    throw err;
  }
}

export async function fetchRapidoDashboardApi({
  range = 'today',
  date = '',
  startDate = '',
  endDate = '',
  signal,
} = {}) {
  try {
    const params = new URLSearchParams();
    if (range) params.append('range', range);
    if (date) params.append('date', date);
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const response = await apiFetch(`${API_BASE}/rentals/rapido-dashboard${qs}`, { signal });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch Rapido dashboard analytics.');
    }
    return data.data;
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.error('Fetch Rapido dashboard error:', err);
    }
    throw err;
  }
}

export async function generateRapidoSharingInvoiceApi(payload) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/rapido-sharing/generate-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to generate Rapido sharing invoice.');
    }
    return data;
  } catch (err) {
    console.error('Generate Rapido sharing invoice error:', err);
    throw err;
  }
}

export async function fetchDriverRentalSummaryApi(driverId = '', driverPhone = '', driverName = '') {
  try {
    const params = new URLSearchParams();
    if (driverId) params.append('driverId', driverId);
    if (driverPhone) params.append('driverPhone', driverPhone);
    if (driverName) params.append('driverName', driverName);
    const response = await apiFetch(`${API_BASE}/rentals/driver-summary?${params.toString()}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch driver rental & Rapido summary.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch driver rental summary error:', err);
    throw err;
  }
}

export async function payEscrowFromWalletApi(leaseId) {
  try {
    const response = await apiFetch(`${API_BASE}/rentals/leases/${encodeURIComponent(leaseId)}/pay-escrow-wallet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to pay remaining escrow from wallet.');
    }
    return data;
  } catch (err) {
    console.error('Pay escrow from wallet error:', err);
    throw err;
  }
}

export async function fetchRentalLeavesApi(filters = {}) {
  const params = new URLSearchParams();
  if (filters.driverId) params.append('driverId', filters.driverId);
  if (filters.driverPhone) params.append('driverPhone', filters.driverPhone);
  if (filters.leaseId) params.append('leaseId', filters.leaseId);
  if (filters.status && filters.status !== 'all') params.append('status', filters.status);
  if (filters.date) params.append('date', filters.date);
  const response = await apiFetch(`${API_BASE}/rentals/leaves?${params.toString()}`);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to fetch leave requests.');
  }
  return data.data;
}

export async function createRentalLeaveApi(payload) {
  const response = await apiFetch(`${API_BASE}/rentals/leaves`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to submit leave request.');
  }
  return data;
}

export async function approveRentalLeaveApi(leaveId, adminNote = '') {
  const response = await apiFetch(`${API_BASE}/rentals/leaves/${encodeURIComponent(leaveId)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminNote })
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to approve leave.');
  }
  return data;
}

export async function rejectRentalLeaveApi(leaveId, adminNote = '') {
  const response = await apiFetch(`${API_BASE}/rentals/leaves/${encodeURIComponent(leaveId)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminNote })
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to reject leave.');
  }
  return data;
}

export async function deleteRentalLeaveApi(leaveId) {
  const response = await apiFetch(`${API_BASE}/rentals/leaves/${encodeURIComponent(leaveId)}`, {
    method: 'DELETE'
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Failed to remove leave entry.');
  }
  return data;
}

// ========================================================
// ESCALATIONS & TICKETING SERVICE API
// ========================================================

export async function fetchEscalationsApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/escalations`);
    if (filters.status && filters.status !== 'all') url.searchParams.append('status', filters.status);
    if (filters.priority && filters.priority !== 'all') url.searchParams.append('priority', filters.priority);
    if (filters.category && filters.category !== 'all') url.searchParams.append('category', filters.category);
    if (filters.search) url.searchParams.append('search', filters.search);
    if (filters.driver) url.searchParams.append('driver', filters.driver);
    if (filters.driverId) url.searchParams.append('driverId', filters.driverId);
    if (filters.phone) url.searchParams.append('phone', filters.phone);
    if (filters.slaBreached) url.searchParams.append('slaBreached', 'true');

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch escalations.');
    }
    return data;
  } catch (err) {
    console.error('Fetch escalations API error:', err);
    throw err;
  }
}

export async function fetchEscalationDetailApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to fetch escalation ${id}.`);
    }
    return data.ticket;
  } catch (err) {
    console.error('Fetch escalation detail error:', err);
    throw err;
  }
}

export async function createEscalationApi(payload) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to create escalation ticket.');
    }
    return data;
  } catch (err) {
    console.error('Create escalation error:', err);
    throw err;
  }
}

export async function updateEscalationApi(id, payload) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to update escalation ${id}.`);
    }
    return data;
  } catch (err) {
    console.error('Update escalation error:', err);
    throw err;
  }
}

export async function addEscalationNoteApi(id, note, user = 'Admin') {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note, user })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to add note.');
    }
    return data;
  } catch (err) {
    console.error('Add escalation note error:', err);
    throw err;
  }
}

export async function resolveEscalationApi(id, resolutionNote = '', driverConfirmed = true, options = {}) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resolutionNote,
        driverConfirmed,
        releaseMaintenanceVehicle: options.releaseMaintenanceVehicle !== false,
        releaseSwapVehicle: options.releaseSwapVehicle !== false
      })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to resolve escalation.');
    }
    return data;
  } catch (err) {
    console.error('Resolve escalation error:', err);
    throw err;
  }
}

export async function fetchAvailableSwapVehiclesApi() {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/available-swap-vehicles`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch available swap vehicles.');
    }
    return data.vehicles || [];
  } catch (err) {
    console.error('Fetch swap vehicles error:', err);
    throw err;
  }
}

export async function sendEscalationToMaintenanceApi(id, payload = {}) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/send-maintenance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to send vehicle to maintenance.');
    }
    return data;
  } catch (err) {
    console.error('Send escalation to maintenance error:', err);
    throw err;
  }
}

export async function swapEscalationVehicleApi(id, payload = {}) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/swap-vehicle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to swap replacement vehicle.');
    }
    return data;
  } catch (err) {
    console.error('Swap escalation vehicle error:', err);
    throw err;
  }
}

export async function fetchEscalationMessagesApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/messages`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve messages.');
    }
    return data.messages || [];
  } catch (err) {
    console.error('Fetch escalation messages error:', err);
    throw err;
  }
}

export async function sendEscalationMessageApi(id, payload = {}) {
  try {
    const response = await apiFetch(`${API_BASE}/escalations/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to deliver message.');
    }
    return data;
  } catch (err) {
    console.error('Send escalation message error:', err);
    throw err;
  }
}

// ========================================================
// TRIPS & REVENUE SHARE API SUITE
// ========================================================

export async function fetchTripsApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/trips`);
    if (filters.status && filters.status !== 'all') url.searchParams.append('status', filters.status);
    if (filters.source && filters.source !== 'all') url.searchParams.append('source', filters.source);
    if (filters.vehicle && filters.vehicle !== 'all') url.searchParams.append('vehicle', filters.vehicle);
    if (filters.driver && filters.driver !== 'all') url.searchParams.append('driver', filters.driver);
    if (filters.search && filters.search.trim()) url.searchParams.append('search', filters.search.trim());

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve trips telemetry.');
    }
    return data;
  } catch (err) {
    console.error('Fetch trips error:', err);
    throw err;
  }
}

export async function fetchTripDetailApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/trips/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to fetch trip ${id}.`);
    }
    return data.trip;
  } catch (err) {
    console.error('Fetch trip detail error:', err);
    throw err;
  }
}

export async function createTripApi(tripData) {
  try {
    const response = await apiFetch(`${API_BASE}/trips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tripData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to log manual trip.');
    }
    return data;
  } catch (err) {
    console.error('Create trip error:', err);
    throw err;
  }
}

export async function importTripsApi(tripsArray) {
  try {
    const response = await apiFetch(`${API_BASE}/trips/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trips: tripsArray })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to import trips statement.');
    }
    return data;
  } catch (err) {
    console.error('Import trips error:', err);
    throw err;
  }
}

export async function updateTripStatusApi(id, statusData) {
  try {
    const response = await apiFetch(`${API_BASE}/trips/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(statusData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to update trip ${id}.`);
    }
    return data;
  } catch (err) {
    console.error('Update trip status error:', err);
    throw err;
  }
}

export async function escalateTripApi(id, escalationData) {
  try {
    const response = await apiFetch(`${API_BASE}/trips/${encodeURIComponent(id)}/escalate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(escalationData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to raise escalation for trip.');
    }
    return data;
  } catch (err) {
    console.error('Escalate trip error:', err);
    throw err;
  }
}

// ========================================================
// MAINTENANCE CONTROL CENTER API SUITE (10-STAGE PIPELINE)
// ========================================================

export async function fetchMaintenanceApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/maintenance`);
    if (filters.stage && filters.stage !== 'all') url.searchParams.append('stage', filters.stage);
    if (filters.status && filters.status !== 'all') url.searchParams.append('status', filters.status);
    if (filters.vehicle && filters.vehicle !== 'all') url.searchParams.append('vehicle', filters.vehicle);
    if (filters.search && filters.search.trim()) url.searchParams.append('search', filters.search.trim());

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve maintenance records.');
    }
    return data;
  } catch (err) {
    console.error('Fetch maintenance error:', err);
    throw err;
  }
}

export async function fetchJobCardDetailApi(id) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to fetch job card ${id}.`);
    }
    return data;
  } catch (err) {
    console.error('Fetch job card detail error:', err);
    throw err;
  }
}

export async function createJobCardApi(cardData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/job-cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cardData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to create job card.');
    }
    return data;
  } catch (err) {
    console.error('Create job card error:', err);
    throw err;
  }
}

export async function updateJobCardApi(id, cardData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cardData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to update job card ${id}.`);
    }
    return data;
  } catch (err) {
    console.error('Update job card error:', err);
    throw err;
  }
}

export async function advanceMaintenanceStageApi(id, stageData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/advance-stage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stageData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || `Failed to advance stage for ${id}.`);
    }
    return data;
  } catch (err) {
    console.error('Advance maintenance stage error:', err);
    throw err;
  }
}

export async function approveEstimateApi(id, estimateData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(estimateData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to approve estimate.');
    }
    return data;
  } catch (err) {
    console.error('Approve estimate error:', err);
    throw err;
  }
}

export async function submitQcApi(id, qcData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/qc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(qcData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to submit QC report.');
    }
    return data;
  } catch (err) {
    console.error('Submit QC error:', err);
    throw err;
  }
}

export async function verifyMaintenanceBillApi(id, billData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(billData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to verify final vendor invoice.');
    }
    return data;
  } catch (err) {
    console.error('Verify bill error:', err);
    throw err;
  }
}

export async function recordMaintenancePaymentApi(id, paymentData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(paymentData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to record maintenance vendor payment.');
    }
    return data;
  } catch (err) {
    console.error('Record payment error:', err);
    throw err;
  }
}

export async function releaseVehicleApi(id, releaseData) {
  try {
    const response = await apiFetch(`${API_BASE}/maintenance/${encodeURIComponent(id)}/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(releaseData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to release vehicle from maintenance.');
    }
    return data;
  } catch (err) {
    console.error('Release vehicle error:', err);
    throw err;
  }
}

// ========================================================
// FUEL & EV CHARGING API CLIENT METHODS
// ========================================================
export async function fetchFuelDataApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/fuel`);
    if (filters.status && filters.status !== 'all') url.searchParams.append('status', filters.status);
    if (filters.search) url.searchParams.append('search', filters.search);
    if (filters.vehicle && filters.vehicle !== 'all') url.searchParams.append('vehicle', filters.vehicle);

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve fuel and charging data.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch fuel data error:', err);
    throw err;
  }
}

export async function startChargingSessionApi(sessionData) {
  try {
    const response = await apiFetch(`${API_BASE}/fuel/session/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sessionData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to start EV charging session.');
    }
    return data;
  } catch (err) {
    console.error('Start charging session error:', err);
    throw err;
  }
}

export async function stopChargingSessionApi(sessionId) {
  try {
    const response = await apiFetch(`${API_BASE}/fuel/session/${encodeURIComponent(sessionId)}/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to stop EV charging session.');
    }
    return data;
  } catch (err) {
    console.error('Stop charging session error:', err);
    throw err;
  }
}

export async function settleChargingSessionApi(sessionId) {
  try {
    const response = await apiFetch(`${API_BASE}/fuel/session/${encodeURIComponent(sessionId)}/settle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to settle EV charging CDR.');
    }
    return data;
  } catch (err) {
    console.error('Settle charging session error:', err);
    throw err;
  }
}

export async function logFuelRecordApi(fuelData) {
  try {
    const response = await apiFetch(`${API_BASE}/fuel/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fuelData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to log fuel record.');
    }
    return data;
  } catch (err) {
    console.error('Log fuel record error:', err);
    throw err;
  }
}

export async function verifyFuelRecordApi(logId, verifyData) {
  try {
    const response = await apiFetch(`${API_BASE}/fuel/log/${encodeURIComponent(logId)}/verify`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(verifyData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to verify fuel log.');
    }
    return data;
  } catch (err) {
    console.error('Verify fuel record error:', err);
    throw err;
  }
}

// ========================================================
// RTO & COMPLIANCE API CLIENT METHODS
// ========================================================
export async function fetchComplianceDataApi(filters = {}) {
  try {
    const url = new URL(`${window.location.origin}${API_BASE}/compliance`);
    if (filters.docType && filters.docType !== 'all') url.searchParams.append('docType', filters.docType);
    if (filters.status && filters.status !== 'all') url.searchParams.append('status', filters.status);
    if (filters.search) url.searchParams.append('search', filters.search);
    if (filters.vehicle && filters.vehicle !== 'all') url.searchParams.append('vehicle', filters.vehicle);

    const response = await apiFetch(url);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to retrieve compliance records.');
    }
    return data.data;
  } catch (err) {
    console.error('Fetch compliance data error:', err);
    throw err;
  }
}

export async function createComplianceDocumentApi(docData) {
  try {
    const response = await apiFetch(`${API_BASE}/compliance/document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(docData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to create compliance document.');
    }
    return data;
  } catch (err) {
    console.error('Create compliance document error:', err);
    throw err;
  }
}

export async function renewComplianceDocumentApi(docId, renewData) {
  try {
    const response = await apiFetch(`${API_BASE}/compliance/document/${encodeURIComponent(docId)}/renew`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(renewData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to renew compliance document.');
    }
    return data;
  } catch (err) {
    console.error('Renew compliance document error:', err);
    throw err;
  }
}

export async function logChallanApi(challanData) {
  try {
    const response = await apiFetch(`${API_BASE}/compliance/challan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(challanData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to log traffic challan.');
    }
    return data;
  } catch (err) {
    console.error('Log challan error:', err);
    throw err;
  }
}

export async function payChallanApi(challanId, paymentData) {
  try {
    const response = await apiFetch(`${API_BASE}/compliance/challan/${encodeURIComponent(challanId)}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(paymentData)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to pay challan.');
    }
    return data;
  } catch (err) {
    console.error('Pay challan error:', err);
    throw err;
  }
}

export async function deductChallanWalletApi(challanId) {
  try {
    const response = await apiFetch(`${API_BASE}/compliance/challan/${encodeURIComponent(challanId)}/deduct-wallet`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Failed to post challan wallet deduction.');
    }
    return data;
  } catch (err) {
    console.error('Deduct challan wallet error:', err);
    throw err;
  }
}

// ========================================================
// GEMINI MULTIMODAL VISION OCR APIS
// ========================================================

export async function checkGeminiOcrStatusApi() {
  try {
    const res = await apiFetch(`${API_BASE}/ocr/status`);
    return await res.json();
  } catch (err) {
    console.warn('Gemini status check warning:', err);
    return { configured: false };
  }
}

export async function scanDocumentWithGeminiApi(imageBase64, docType = 'all') {
  try {
    const res = await apiFetch(`${API_BASE}/ocr/gemini`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: imageBase64, docType })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Gemini Vision OCR extraction failed.');
    }
    return data.data;
  } catch (err) {
    console.error('Gemini OCR API error:', err);
    throw err;
  }
}
