import { API_BASE } from '../config';

// Profiles can carry document photos, which take a while on slow mobile data.
const TIMEOUT_MS = 60000;
let token = '';
let onSessionExpired = () => {};

export const setApiToken = value => { token = value || ''; };
export const setSessionExpiredHandler = handler => { onSessionExpired = handler; };

// Errors carry `status` (0 = the server was not reached) and the server's reply in `data`.
function apiError(message, status, data = {}) {
  return Object.assign(new Error(message), { status, data });
}

async function request(path, { method = 'GET', body } = {}) {
  const usedToken = token;
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (usedToken) {
    headers.Authorization = `Bearer ${usedToken}`;
    headers['X-Sikhar-Session'] = usedToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  let data;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    data = await response.json().catch(() => null);
  } catch {
    throw apiError('Could not reach the server. Please check your internet and try again.', 0);
  } finally {
    clearTimeout(timer);
  }

  if (!data) throw apiError('The server is not available right now. Please try again in a moment.', 0);
  if (response.status === 401 && data.code === 'SESSION_REQUIRED' && usedToken && usedToken === token) onSessionExpired();
  if (!response.ok) throw apiError(data.message || 'Something went wrong. Please try again.', response.status, data);
  return data;
}

const post = (path, body = {}) => request(path, { method: 'POST', body });
const invoicePath = id => `/rentals/invoices/${encodeURIComponent(id)}`;

// ---- Sign in ----
export const checkDriver = identifier => post('/auth/driver/check-email', { identifier: identifier.trim() });
export const registerDriver = (identifier, password) => post('/auth/driver/register', { identifier: identifier.trim(), password });
export const loginDriver = (identifier, password) => post('/auth/driver/login', { identifier: identifier.trim(), password });
export const logoutDriver = () => post('/auth/logout');

// ---- Driver data. The server limits every reply to the signed-in driver. ----
export const fetchProfile = async () => (await request('/auth/driver/me')).user;
export const fetchSummary = async () => (await request('/rentals/driver-summary')).data;
export const fetchInvoices = async () => (await request('/rentals/invoices')).data?.invoices || [];
export const fetchDocuments = driverId => request(`/drivers/${encodeURIComponent(driverId)}/documents`);
export const fetchTickets = () => request('/escalations');

// ---- Driver actions ----
export const createLeave = payload => post('/rentals/leaves', payload);
export const createTicket = payload => post('/escalations', payload);
export const payInvoiceFromWallet = (id, amount) => post(`${invoicePath(id)}/pay-wallet`, { amount });
export const payInvoiceDemo = (id, { amount, paymentMode, razorpayPaymentId }) =>
  post(`${invoicePath(id)}/pay-razorpay-demo`, { amount, paymentMode, razorpayPaymentId });
export const topupWalletDemo = (driverId, { amount, paymentMode = 'UPI', upiId = '', razorpayPaymentId } = {}) =>
  post(`/drivers/${encodeURIComponent(driverId)}/wallet/topup-razorpay-demo`, {
    amount,
    paymentMode,
    ...(upiId ? { upiId } : {}),
    ...(razorpayPaymentId ? { razorpayPaymentId } : {})
  });
