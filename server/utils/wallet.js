import { toDateOnly } from './dates.js';
import { matchesDriver } from './driverMatch.js';

export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

// First amount in a display text: "₹1,142.86 / daily (Incl. 5% GST)" -> 1142.86.
// Texts without a rupee amount, such as "5 Daily Earning Slabs", give 0.
export function parseRupees(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : 0;
  const match = String(text ?? '').trim().match(/^(?:₹\s*)?([\d,]+(?:\.\d+)?)(?=\s*(?:$|\/|\(|per\b))/i);
  return match ? Number(match[1].replace(/,/g, '')) || 0 : 0;
}

export function invoiceDue(invoice) {
  if (!invoice || invoice.status === 'Paid' || invoice.status === 'Waived') return 0;
  const due = invoice.balanceDue !== undefined && invoice.balanceDue !== null
    ? Number(invoice.balanceDue)
    : (Number(invoice.totalAmount) || 0) - (Number(invoice.amountPaid) || 0);
  return Math.max(0, roundMoney(due));
}

// Checks whether an automated invoice is backed by a started (Active or Ended) lease covering its date.
export function hasStartedCoveringLease(invoice, leases = [], driverRef = null) {
  if (!invoice) return false;
  if (invoice.source === 'manual' || invoice.manualOverride) return true;

  const ref = driverRef || {
    id: invoice.driverId || invoice.customerId,
    phone: invoice.driverPhone || invoice.customerPhone,
    name: invoice.driverName || invoice.customerName
  };

  if (invoice.source === 'escrow-deposit') {
    const matched = (leases || []).find(
      (l) =>
        (invoice.leaseId && l.id === invoice.leaseId) ||
        (invoice.leaseNumber && l.leaseNumber === invoice.leaseNumber) ||
        matchesDriver(ref, l)
    );
    return Boolean(matched && !['Cancelled', 'Terminated'].includes(matched.status));
  }

  const dateOnly = toDateOnly(invoice.invoiceDate || invoice.startDate);
  const isRapidoInv = invoice.source === 'rapido-sharing';

  return (leases || []).some((l) => {
    if (!l || (l.status !== 'Active' && l.status !== 'Ended')) return false;
    if (isRapidoInv && !String(l.dealType || '').toLowerCase().includes('revenue')) return false;

    const idOrNoMatch =
      (invoice.leaseId && l.id === invoice.leaseId) ||
      (invoice.leaseNumber && l.leaseNumber === invoice.leaseNumber);
    if (!idOrNoMatch && !matchesDriver(ref, l)) return false;

    const startOnly = toDateOnly(l.startDate);
    const endOnly = toDateOnly(l.endDate);
    const endedOnly = l.status === 'Ended' ? toDateOnly(l.endedAt) : '';
    if (dateOnly && startOnly && dateOnly < startOnly) return false;
    if (dateOnly && endOnly && dateOnly > endOnly) return false;
    if (dateOnly && endedOnly && dateOnly > endedOnly) return false;
    return true;
  });
}

// Wallet dues are the wallet's own record of the same unpaid invoices, so the two are
// never added together. The larger one also covers dues that have no invoice.
export function totalOutstanding(wallet, openInvoices) {
  const invoiceTotal = (openInvoices || []).reduce((sum, invoice) => sum + invoiceDue(invoice), 0);
  const spendable = Number(wallet?.spendableBalance) || 0;
  return roundMoney(Math.max(
    invoiceTotal,
    Number(wallet?.outstandingDues) || 0,
    Number(wallet?.pendingLeaseDues) || 0,
    spendable < 0 ? -spendable : 0
  ));
}

// The wallet's pending entry for an invoice. Entries of the same lease that belong
// to another invoice must not be used.
export function findPendingItem(items, invoice) {
  const invoiceNumber = invoice.invoiceNumber || invoice.id;
  return (items || []).find(item => item.invoiceNumber && item.invoiceNumber === invoiceNumber) ||
    (items || []).find(item =>
      !item.invoiceNumber &&
      ((invoice.leaseId && item.leaseId === invoice.leaseId) || (invoice.leaseNumber && item.leaseNumber === invoice.leaseNumber))
    );
}

// Takes a payment for an invoice off the wallet's record of dues.
export function reduceWalletDues(wallet, invoice, amount) {
  const paid = Number(amount) || 0;
  if (!wallet || paid <= 0) return null;
  wallet.outstandingDues = Math.max(0, roundMoney((Number(wallet.outstandingDues) || 0) - paid));
  if (invoice.source === 'escrow-deposit' || !Array.isArray(wallet.pendingLeases)) return null;
  const item = findPendingItem(wallet.pendingLeases, invoice);
  if (item) {
    const due = Number(item.pendingAmount) || 0;
    const applied = Math.min(paid, due);
    item.paidAmount = roundMoney((Number(item.paidAmount) || 0) + applied);
    item.pendingAmount = roundMoney(due - applied);
    wallet.pendingLeases = wallet.pendingLeases.filter(entry => Number(entry.pendingAmount) > 0);
  }
  wallet.pendingLeaseDues = roundMoney(wallet.pendingLeases.reduce((sum, entry) => sum + (Number(entry.pendingAmount) || 0), 0));
  return item || null;
}

export function summarizeInvoices(invoices) {
  const list = invoices || [];
  const total = pick => roundMoney(list.reduce((sum, invoice) => sum + (Number(pick(invoice)) || 0), 0));
  return {
    totalInvoices: list.length,
    totalBilled: total(invoice => invoice.totalAmount),
    totalCollected: total(invoice => invoice.amountPaid),
    totalPending: total(invoiceDue),
    paidCount: list.filter(invoice => invoice.status === 'Paid').length,
    overdueCount: list.filter(invoice => invoice.status !== 'Paid' && invoice.status !== 'Waived').length,
    partialCount: list.filter(invoice => invoice.status === 'Partially Paid' || (invoice.amountPaid > 0 && invoice.balanceDue > 0)).length
  };
}

// Takes an amount out of a wallet and records it. The balance may go below zero, which shows as dues.
export function postWalletDeduction(driver, { id, amount, type, method }) {
  driver.wallet = driver.wallet || { postedBalance: 0, activeHolds: 0, spendableBalance: 0, outstandingDues: 0, recentTransactions: [] };
  const wallet = driver.wallet;
  const previous = Number(wallet.spendableBalance) || 0;
  const spendable = roundMoney(previous - amount);
  wallet.postedBalance = roundMoney((Number(wallet.postedBalance ?? previous) || 0) - amount);
  wallet.spendableBalance = spendable;
  if (spendable < 0) wallet.outstandingDues = Math.max(Number(wallet.outstandingDues) || 0, -spendable);

  if (Number(wallet.outstandingDues) > 0) wallet.status = 'Breached';
  else wallet.status = spendable <= Number(wallet.lowBalanceThreshold || 500) ? 'Low Balance' : 'Healthy';

  const now = new Date();
  const rupees = value => Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const transaction = {
    id,
    date: `${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`,
    type,
    amount: `-₹${rupees(amount)}`,
    method,
    status: 'Deducted',
    balanceAfter: `${spendable >= 0 ? '+ ' : '- '}₹${rupees(spendable)}`
  };
  wallet.recentTransactions = [transaction, ...(wallet.recentTransactions || [])];
  if (Array.isArray(wallet.transactionHistory)) wallet.transactionHistory = [transaction, ...wallet.transactionHistory];
  return transaction;
}
