export const cleanText = (value = '') =>
  String(value)
    .replaceAll('â‚¹', '₹')
    .replaceAll('âˆ’', '−')
    .replaceAll('Â·', '·')
    .replaceAll(' · ', ' • ')
    .replaceAll('â€¢', '•')
    .replace(/Escrow Security Deposit/gi, 'Security Deposit')
    .replace(/Escrow Deposit/gi, 'Security Deposit')
    .replace(/Held in Escrow/gi, 'Security Deposit Held')
    .replace(/Secured in Escrow/gi, 'Security Deposit Held')
    .replace(/\bEscrow\b/gi, 'Security Deposit')
    .trim();

export const formatInr = (value, { decimals = 0, showPlus = false } = {}) => {
  const num = Number(value || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  if (num < 0) return `−₹${absFormatted}`;
  if (num > 0 && showPlus) return `+₹${absFormatted}`;
  return `₹${absFormatted}`;
};

export const formatShortDate = (value) => {
  if (!value) return '—';
  const raw = cleanText(value);
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }
  return raw;
};

export const formatLedgerDate = (value) => {
  if (!value) return '—';
  const raw = cleanText(value);

  // Convert raw ISO timestamps (e.g. 2026-12-13T18:44:57.944Z) to readable IST date + time
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    }
  }

  return formatShortDate(raw);
};

export const parseNumericAmount = (value) => {
  const cleaned = cleanText(value).replace(/,/g, '');
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
};

export const parseDealDailyRate = (deal = {}) => {
  const rateStr = cleanText(deal?.rate || '');
  if (!rateStr) return 0;
  const match = rateStr.replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
};

export const parseEscrowAmount = (wallet = {}, deal = {}) => {
  const direct = Number(wallet?.escrowHeld || 0);
  if (direct > 0) return direct;
  const depositStr = cleanText(deal?.deposit || '');
  const match = depositStr.replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
};

/**
 * Extracts invoice references like INV-26-9794301 from strings.
 */
const extractInvoiceRef = (text = '') => {
  const match = cleanText(text).match(/\bINV-[A-Z0-9-]+\b/i);
  return match ? match[0].toUpperCase() : null;
};

/**
 * Deduplicates wallet transactions across wallet.transactionHistory,
 * wallet.recentTransactions, and synthetic source='invoice' echoes.
 */
export const dedupeDriverTransactions = (wallet = {}) => {
  const combined = [
    ...(Array.isArray(wallet.transactionHistory) ? wallet.transactionHistory : []),
    ...(Array.isArray(wallet.recentTransactions) ? wallet.recentTransactions : [])
  ];

  const seenKeys = new Set();
  const deduped = [];

  for (const tx of combined) {
    if (!tx) continue;
    const key = tx.id || `${tx.date}|${tx.type}|${tx.amount}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(tx);
  }

  // Collect invoice references already represented by primary wallet ledger rows
  const primaryInvoiceRefs = new Set();
  for (const tx of deduped) {
    if (tx.source === 'invoice') continue;
    const refFromId = extractInvoiceRef(tx.id);
    const refFromMethod = extractInvoiceRef(tx.method);
    const refFromType = extractInvoiceRef(tx.type);
    if (refFromId) primaryInvoiceRefs.add(refFromId);
    if (refFromMethod) primaryInvoiceRefs.add(refFromMethod);
    if (refFromType) primaryInvoiceRefs.add(refFromType);
  }

  const filtered = deduped.filter((tx) => {
    // Drop synthetic invoice duplicate if primary wallet ledger already recorded that invoice
    if (tx.source === 'invoice') {
      const invRef = extractInvoiceRef(tx.id) || extractInvoiceRef(tx.method);
      if (invRef && primaryInvoiceRefs.has(invRef)) {
        return false;
      }
    }
    return true;
  });

  const nonOnboarding = filtered.filter((tx) => {
    const isOnboarding = String(tx.type || '').toLowerCase() === 'account created';
    const amtNum = Math.abs(parseNumericAmount(tx.amount));
    return !(isOnboarding && amtNum === 0);
  });

  return nonOnboarding.length > 0 ? nonOnboarding : filtered;
};
