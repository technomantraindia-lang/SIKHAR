export function getInvoiceChargeInfo(inv = {}) {
  const src = String(inv.source || '').toLowerCase();
  const notes = String(inv.notes || '');
  const deal = String(inv.dealType || '').toLowerCase();

  if (src === 'escrow-deposit' || /escrow|security deposit/i.test(notes)) {
    return {
      shortLabel: 'Escrow Deposit (DP)',
      title: 'Security Deposit (Escrow / DP) Payment',
      detail: `Cut for Security Deposit (DP / Escrow) · ${inv.leaseNumber || inv.leaseId || 'Lease Agreement'}`,
      bg: '#eff6ff',
      color: '#1d4ed8'
    };
  }

  if (src === 'rapido-sharing' || deal.includes('revenue')) {
    const dPct = inv.rapidoMeta?.driverSharePercent ?? 75;
    const sPct = inv.rapidoMeta?.sikharSharePercent ?? 25;
    const slabNote = inv.rapidoMeta?.appliedSlab?.label ? ` · Slab ${inv.rapidoMeta.appliedSlab.label}` : '';
    const tripsNote = inv.rapidoMeta?.tripCount ? `${inv.rapidoMeta.tripCount} trips · ` : '';
    const loginNote = inv.rapidoMeta?.loginHoursLabel ? ` · Login: ${inv.rapidoMeta.loginHoursLabel}` : '';
    return {
      shortLabel: 'Rapido Revenue Share',
      title: `Rapido Revenue Share · Payable to Sikhar (${sPct}%)`,
      detail: `${tripsNote}Driver to pay Sikhar ${sPct}% (${dPct}% Driver / ${sPct}% Sikhar)${slabNote}${loginNote}`,
      bg: '#f5f3ff',
      color: '#6d28d9'
    };
  }

  return {
    shortLabel: 'Daily Lease Rental',
    title: 'Daily Commercial Lease Rental Fee',
    detail: `Cut as Daily Lease Fee · ${inv.leaseNumber || inv.leaseId || 'Lease'} (${inv.period || inv.invoiceDate || ''})`,
    bg: '#f0fdf4',
    color: '#15803d'
  };
}
