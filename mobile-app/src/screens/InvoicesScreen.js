import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PaymentSheet, { showMessage, unconfirmedText } from '../components/PaymentSheet';
import { Button, Card, Empty, FilterTabs, MoneyRow, Pill, Row, Screen, Sheet, confirmAction } from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { payInvoiceFromWallet } from '../services/api';
import { colors, space, type } from '../theme';
import { cleanText, formatInr, formatShortDate } from '../utils/driverPortalUtils';
import { getInvoiceChargeInfo } from '../utils/invoiceChargeLabel';
import { getDues, getGstSplit, getInvoiceAmounts, getRapidoSlab, invoiceKey, isRapidoInvoice, shareInvoicePdf } from '../utils/invoicePdf';

const PAGE = 20;
const money = value => formatInr(value, { decimals: 2 });
const rupees = value => `₹${Number(value || 0).toLocaleString('en-IN')}`;
const isRevenue = dealType => String(dealType || '').toLowerCase().includes('revenue');

export default function InvoicesScreen() {
  const { driver, summary, refresh } = useDriver();
  const { t, tx } = useLanguage();
  const [filter, setFilter] = useState('unpaid');
  const [limit, setLimit] = useState(PAGE);
  const [selectedKey, setSelectedKey] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [sharing, setSharing] = useState(false);
  const walletLock = useRef(false);
  const pdfLock = useRef(false);

  const known = summary?.invoices || driver.invoices || [];
  const knownKeys = new Set(known.map(invoiceKey));
  const invoices = [...(summary?.todayInvoices || []).filter(inv => !knownKeys.has(invoiceKey(inv))), ...known];
  const dues = getDues(driver, summary);
  const isPaid = inv => getInvoiceAmounts(inv).isPaid;
  const list = filter === 'all' ? invoices : invoices.filter(inv => isPaid(inv) === (filter === 'paid'));
  const selected = invoices.find(inv => invoiceKey(inv) === selectedKey);

  const statusOf = inv => {
    const { isPaid, isPartial } = getInvoiceAmounts(inv);
    if (isPaid) return { text: tx('Paid', 'भुगतान हुआ'), tone: 'green' };
    if (isPartial) return { text: tx('Part paid', 'आधा भुगतान'), tone: 'amber' };
    return { text: tx('Pending', 'बकाया'), tone: 'red' };
  };

  const chargeName = inv => {
    const label = getInvoiceChargeInfo(inv).shortLabel;
    if (label === 'Security Deposit') return t('securityDeposit');
    if (label === 'Rapido Revenue Share') return tx(label, 'रैपिडो कमाई हिस्सा');
    return tx(label, 'रोज़ का लीज़ किराया');
  };

  const payFromWallet = async inv => {
    const { due } = getInvoiceAmounts(inv);
    if (walletLock.current || due <= 0) return;
    walletLock.current = true;
    const number = cleanText(inv.invoiceNumber || inv.id);
    try {
      const yes = await confirmAction(
        tx('Pay from wallet?', 'वॉलेट से भुगतान करें?'),
        tx(`Pay ${money(due)} for invoice ${number} to Sikhar from your wallet?`, `चालान ${number} के लिए ${money(due)} वॉलेट से शिखर को दें?`),
        { ok: t('payNow'), cancel: tx('Cancel', 'रद्द करें') }
      );
      if (!yes) return;
      setPayingId(invoiceKey(inv));
      const res = await payInvoiceFromWallet(invoiceKey(inv), due);
      await refresh();
      showMessage(tx('Payment done', 'भुगतान हो गया'), cleanText(res.message || number));
    } catch (err) {
      if (err.status === 0) {
        refresh();
        showMessage(tx('Payment not confirmed', 'भुगतान की पुष्टि नहीं हुई'), unconfirmedText(tx));
      } else {
        showMessage(tx('Payment failed', 'भुगतान नहीं हुआ'), cleanText(err.message));
      }
    } finally {
      walletLock.current = false;
      setPayingId(null);
    }
  };

  const downloadPdf = async inv => {
    if (pdfLock.current) return;
    pdfLock.current = true;
    setSharing(true);
    try {
      await shareInvoicePdf(inv, driver);
    } catch (err) {
      showMessage(tx('Could not make the PDF', 'PDF नहीं बन सका'), err.message);
    } finally {
      pdfLock.current = false;
      setSharing(false);
    }
  };

  const choose = next => {
    setFilter(next);
    setLimit(PAGE);
  };

  const renderInvoice = (inv, index, shown) => {
    const { total, due, isPaid: paid } = getInvoiceAmounts(inv);
    const status = statusOf(inv);
    return (
      <MoneyRow
        key={invoiceKey(inv) || index}
        title={chargeName(inv)}
        subtitle={formatShortDate(inv.invoiceDate || inv.dueDate || inv.date)}
        amount={formatInr(paid ? total : due)}
        note={status.text}
        noteColor={{ green: colors.green, amber: colors.amber, red: colors.red }[status.tone]}
        right={paid ? null : <Button small title={tx('Pay', 'चुकाएँ')} onPress={() => setSelectedKey(invoiceKey(inv))} />}
        onPress={paid ? () => setSelectedKey(invoiceKey(inv)) : undefined}
        last={index === shown.length - 1}
      />
    );
  };

  // Only drivers on a revenue-share plan have daily Rapido earnings.
  const renderEarnings = () => {
    const rapido = summary?.rapidoSummary;
    if (!isRevenue(summary?.activeLease?.dealType || driver.deal?.type) || !rapido) return null;
    const { today, appliedSlab, driverSharePercent, sikharSharePercent } = rapido;
    return (
      <Card title={tx("Today's Rapido earnings", 'आज की रैपिडो कमाई')} subtitle={cleanText(appliedSlab?.label || '')}>
        <Row label={tx('Trips', 'ट्रिप')} value={today?.tripCount || 0} />
        <Row label={tx('Total earnings', 'कुल कमाई')} value={rupees(today?.grossEarnings)} />
        <Row label={`${tx('Your share', 'आपका हिस्सा')} (${driverSharePercent ?? '—'}%)`} value={rupees(today?.driverShare)} valueColor={colors.green} />
        <Row label={`Sikhar (${sikharSharePercent ?? '—'}%)`} value={rupees(today?.sikharShare)} last />
      </Card>
    );
  };

  const renderDetail = inv => {
    const { total, paid, due, isPaid: settled } = getInvoiceAmounts(inv);
    const rapido = isRapidoInvoice(inv);
    const slab = getRapidoSlab(inv);
    const { gstPct, gst, base } = getGstSplit(inv);
    const status = statusOf(inv);
    const canPay = !settled && due > 0;
    return (
      <>
        <View style={s.head}>
          <View style={s.flex}>
            <Text style={type.small}>{canPay ? tx('To pay', 'देना बाकी') : t('totalPayableSikhar')}</Text>
            <Text style={type.title}>{money(canPay ? due : total)}</Text>
          </View>
          <Pill text={status.text} tone={status.tone} />
        </View>

        {canPay ? (
          <View style={s.actions}>
            <Button
              title={tx('Pay from wallet', 'वॉलेट से भुगतान')}
              icon="wallet-outline"
              loading={payingId === invoiceKey(inv)}
              disabled={Boolean(payingId)}
              onPress={() => payFromWallet(inv)}
            />
            <Button
              title={tx('Demo online payment', 'डेमो ऑनलाइन भुगतान')}
              icon="card-outline"
              variant="outline"
              disabled={Boolean(payingId)}
              onPress={() => setPayTarget(inv)}
            />
          </View>
        ) : null}

        <Row label={tx('Invoice number', 'चालान नंबर')} value={cleanText(inv.invoiceNumber || inv.id)} />
        <Row label={tx('Date', 'तारीख')} value={formatShortDate(inv.invoiceDate || inv.date)} />
        <Row label={tx('Last date to pay', 'भुगतान की आखिरी तारीख')} value={formatShortDate(inv.dueDate || inv.invoiceDate)} />
        <Row label={t('vehicleLabel')} value={cleanText(inv.vehicleRegistration || driver.vehicle?.registration || '')} />
        {rapido ? (
          <>
            {slab.trips > 0 ? <Row label={tx('Trips', 'ट्रिप')} value={slab.trips} /> : null}
            <Row label={tx('Total earnings', 'कुल कमाई')} value={money(slab.gross)} />
            <Row label={`${tx('Your share', 'आपका हिस्सा')} (${slab.driverPct}%)`} value={money(slab.driverShare)} valueColor={colors.green} />
            <Row label={`Sikhar (${slab.sikharPct}%)`} value={money(slab.sikharShare)} />
          </>
        ) : (
          <>
            <Row label={tx('Rent', 'किराया')} value={money(base)} />
            <Row label={`GST (${gstPct}%)`} value={money(gst)} />
          </>
        )}
        <Row label={tx('Total', 'कुल')} value={money(total)} />
        <Row label={t('amountPaid')} value={money(paid)} valueColor={colors.green} last={!(settled && inv.paymentMethod)} />
        {settled && inv.paymentMethod ? <Row label={tx('Paid by', 'भुगतान का तरीका')} value={cleanText(inv.paymentMethod)} last /> : null}
        {inv.notes ? <Text style={type.small}>{cleanText(inv.notes)}</Text> : null}

        <Button title={tx('Download PDF', 'PDF डाउनलोड करें')} icon="download-outline" variant="outline" loading={sharing} style={s.pdf} onPress={() => downloadPdf(inv)} />
      </>
    );
  };

  const paymentSheet = <PaymentSheet invoice={payTarget} onClose={() => setPayTarget(null)} />;

  return (
    <Screen
      hero={
        <>
          <Text style={s.soft}>{tx('To pay', 'देना बाकी')}</Text>
          <Text style={s.total} numberOfLines={1} adjustsFontSizeToFit>{formatInr(dues.total)}</Text>
          <Text style={s.soft}>
            {dues.total > 0
              ? tx(`${dues.unpaid.length} unpaid invoice${dues.unpaid.length === 1 ? '' : 's'}`, `${dues.unpaid.length} चालान बकाया`)
              : t('allCleared')}
          </Text>
        </>
      }
    >
      {dues.leaseDue > 0 || dues.depositDue > 0 ? (
        <Card title={tx('Other dues', 'दूसरा बकाया')} subtitle={tx('Pay these at the hub.', 'यह हब पर जमा करें।')}>
          {dues.leaseDue > 0 ? <Row label={tx('Lease rent', 'लीज़ किराया')} value={formatInr(dues.leaseDue)} last={!dues.depositDue} /> : null}
          {dues.depositDue > 0 ? <Row label={t('securityDeposit')} value={formatInr(dues.depositDue)} last /> : null}
        </Card>
      ) : null}

      <FilterTabs
        value={filter}
        onChange={choose}
        options={[
          { value: 'unpaid', label: `${tx('To pay', 'देना बाकी')} (${invoices.filter(inv => !isPaid(inv)).length})` },
          { value: 'paid', label: tx('Paid', 'भुगतान हुआ') },
          { value: 'all', label: tx('All', 'सभी') }
        ]}
      />
      {list.length === 0
        ? <Empty text={filter === 'unpaid' ? tx('Nothing to pay', 'कुछ बकाया नहीं') : tx('No invoices here', 'यहाँ कोई चालान नहीं')} icon="receipt-outline" />
        : <Card style={s.list}>{list.slice(0, limit).map(renderInvoice)}</Card>}
      {list.length > limit ? <Button title={tx('Show more', 'और देखें')} variant="outline" onPress={() => setLimit(limit + PAGE)} /> : null}

      {renderEarnings()}

      <Sheet
        visible={Boolean(selected)}
        title={selected ? chargeName(selected) : ''}
        onClose={() => setSelectedKey(null)}
      >
        {selected ? renderDetail(selected) : null}
        {/* Nested, so the payment panel opens above this one on iOS too. */}
        {selected ? paymentSheet : null}
      </Sheet>
      {selected ? null : paymentSheet}
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  soft: { ...type.small, color: colors.onNavySoft },
  total: { ...type.display, color: colors.onNavy },
  list: { paddingVertical: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  actions: { gap: space.sm, marginVertical: space.md },
  pdf: { marginTop: space.lg }
});
