import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import PaymentSheet, { showMessage, unconfirmedText } from '../components/PaymentSheet';
import { Button, Card, Chips, Empty, ListItem, Pill, Row, Screen, SectionTitle, Sheet, StatCard, StatGrid, confirmAction } from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { payInvoiceFromWallet } from '../services/api';
import { colors, space, type } from '../theme';
import { cleanText, formatInr, formatShortDate } from '../utils/driverPortalUtils';
import { getInvoiceChargeInfo } from '../utils/invoiceChargeLabel';
import { getGstSplit, getInvoiceAmounts, getRapidoSlab, invoiceKey, isRapidoInvoice, shareInvoicePdf } from '../utils/invoicePdf';

const PAGE = 20;
const money = value => formatInr(value, { decimals: 2 });
const rupees = value => `₹${Number(value || 0).toLocaleString('en-IN')}`;
const isRevenue = dealType => String(dealType || '').toLowerCase().includes('revenue');

export default function InvoicesScreen() {
  const { driver, summary, refresh } = useDriver();
  const { t, tx } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [selectedKey, setSelectedKey] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [sharing, setSharing] = useState(false);
  const walletLock = useRef(false);
  const pdfLock = useRef(false);

  const invoices = summary?.invoices || driver.invoices || [];
  const todayInvoices = summary?.todayInvoices || [];
  const pending = invoices.filter(inv => !getInvoiceAmounts(inv).isPaid);
  const totalOutstanding = pending.reduce((sum, inv) => sum + getInvoiceAmounts(inv).due, 0);
  const totalPaid = invoices.reduce((sum, inv) => sum + Number(inv.amountPaid || 0), 0);
  const list = filter === 'pending' ? pending : filter === 'today' ? todayInvoices : invoices;
  const selected = [...invoices, ...todayInvoices].find(inv => invoiceKey(inv) === selectedKey);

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

  const taxNote = inv => (isRapidoInvoice(inv)
    ? tx('As per Slab · No Extra GST', 'स्लैब के अनुसार · अलग GST नहीं')
    : tx('GST Added', 'GST शामिल'));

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

  // Wallet payment is the one filled button; the others sit side by side when their labels fit.
  const invoiceActions = (inv, other) => {
    const { isPaid, due } = getInvoiceAmounts(inv);
    const canPay = !isPaid && due > 0;
    return (
      <View style={s.actions}>
        {canPay ? (
          <Button
            title={tx('Pay from wallet', 'वॉलेट से भुगतान')}
            loading={payingId === invoiceKey(inv)}
            disabled={Boolean(payingId)}
            onPress={() => payFromWallet(inv)}
          />
        ) : null}
        <View style={s.pair}>
          {canPay ? (
            <Button
              title={tx('Demo online payment', 'डेमो ऑनलाइन भुगतान')}
              variant="outline"
              style={s.pairItem}
              disabled={Boolean(payingId)}
              onPress={() => setPayTarget(inv)}
            />
          ) : null}
          {other}
        </View>
      </View>
    );
  };

  const choose = next => {
    setFilter(next);
    setLimit(PAGE);
  };

  const activeSlab = () => {
    const lease = summary?.activeLease;
    return lease && isRevenue(lease.dealType) ? cleanText(summary?.rapidoSummary?.appliedSlab?.label || '') : '';
  };

  const leaseRate = () => {
    const lease = summary?.activeLease;
    const rapido = summary?.rapidoSummary;
    const dealType = cleanText(lease?.dealType || driver.deal?.type || '');
    if (lease && isRevenue(lease.dealType)) {
      const useSlab = lease.revenueSlabs?.length > 0;
      const driverPct = useSlab ? rapido?.driverSharePercent : lease.driverSharePercent || rapido?.driverSharePercent;
      const sikharPct = useSlab ? rapido?.sikharSharePercent : lease.sikharSharePercent || rapido?.sikharSharePercent;
      return { value: `${driverPct ?? '—'}% / ${sikharPct ?? '—'}%`, hint: `${tx('Driver', 'ड्राइवर')} / Sikhar` };
    }
    if (lease) {
      return { value: rupees(lease.rateAmount || lease.dailyRate), hint: [tx('per day', 'प्रति दिन'), dealType].filter(Boolean).join(' · ') };
    }
    return { value: cleanText(driver.deal?.rate || '') || tx('Not assigned', 'तय नहीं'), hint: dealType };
  };

  const renderToday = () => {
    const lease = summary.activeLease;
    const rapido = summary.rapidoSummary;
    const today = rapido?.today;
    const leaveDays = (summary.approvedLeaveDates || []).length;
    return (
      <Card title={tx('Today', 'आज')} subtitle={formatShortDate(summary.todayDate)}>
        <Row
          label={tx('Lease', 'लीज़')}
          value={lease
            ? cleanText([lease.leaseNumber, lease.dealType, lease.vehicleRegistration].filter(Boolean).join(' · '))
            : tx('No active lease', 'कोई चालू लीज़ नहीं')}
        />
        {lease ? <Row label={tx('Term', 'अवधि')} value={`${formatShortDate(lease.startDate)} → ${lease.endDate ? formatShortDate(lease.endDate) : tx('Open', 'जारी')}`} /> : null}
        {isRevenue(lease?.dealType || driver.deal?.type) ? (
          <>
            {activeSlab() ? <Row label={tx('Active slab', 'चालू स्लैब')} value={activeSlab()} /> : null}
            <Row label={tx('Rapido trips', 'रैपिडो ट्रिप')} value={today?.tripCount || 0} />
            <Row label={tx('Total earnings', 'कुल कमाई')} value={rupees(today?.grossEarnings)} />
            <Row label={`${tx('Your share', 'आपका हिस्सा')} ${rapido?.driverSharePercent ?? '—'}%`} value={rupees(today?.driverShare)} valueColor={colors.green} />
            <Row label={`Sikhar ${rapido?.sikharSharePercent ?? '—'}%`} value={rupees(today?.sikharShare)} />
          </>
        ) : (
          <>
            {lease ? <Row label={tx('Daily rent', 'रोज़ का किराया')} value={`${rupees(lease.rateAmount || lease.dailyRate)} / ${tx('day', 'दिन')}`} /> : null}
            <Row
              label={t('leaves')}
              value={summary.todayOnLeave
                ? tx('On leave today · No rent', 'आज छुट्टी · किराया नहीं')
                : tx(`${leaveDays} approved leave day${leaveDays === 1 ? '' : 's'}`, `${leaveDays} मंज़ूर छुट्टी के दिन`)}
              valueColor={summary.todayOnLeave ? colors.red : undefined}
            />
          </>
        )}
        {todayInvoices.length === 0
          ? <Text style={[type.small, s.note]}>{tx('No invoice for today yet', 'आज का कोई चालान अभी नहीं')}</Text>
          : todayInvoices.slice(0, PAGE).map((inv, index) => (
            <ListItem
              key={invoiceKey(inv) || index}
              title={cleanText(inv.invoiceNumber || inv.id)}
              subtitle={`${chargeName(inv)} · ${statusOf(inv).text}`}
              onPress={() => setSelectedKey(invoiceKey(inv))}
              last={index === todayInvoices.length - 1}
            />
          ))}
      </Card>
    );
  };

  const renderInvoice = (inv, index) => {
    const { total, due, paid, isPaid, isPartial } = getInvoiceAmounts(inv);
    const status = statusOf(inv);
    const gross = inv.rapidoMeta?.grossEarnings;
    return (
      <Card key={invoiceKey(inv) || index}>
        <View style={s.head}>
          <Text style={[type.strong, s.flex]}>{cleanText(inv.invoiceNumber || inv.id)}</Text>
          <Pill text={status.text} tone={status.tone} />
        </View>
        <Text style={type.small}>{chargeName(inv)}</Text>
        <Text style={type.small}>
          {formatShortDate(inv.invoiceDate || inv.dueDate || inv.date)} · {cleanText(inv.vehicleRegistration || driver.vehicle?.registration || '—')}
        </Text>
        <Text style={[type.title, s.total]}>{money(total)}</Text>
        <Text style={type.small}>{taxNote(inv)}</Text>
        {gross > 0 ? <Text style={type.small}>{tx('Total earnings', 'कुल कमाई')}: {money(gross)}</Text> : null}
        {isPartial ? <Text style={type.small}>{t('amountPaid')}: {money(paid)}</Text> : null}
        {!isPaid ? <Text style={[type.amount, s.note, due > 0 && s.due]}>{tx('Balance due', 'बकाया')}: {money(due)}</Text> : null}
        {invoiceActions(inv, (
          <Button title={tx('View invoice', 'चालान देखें')} variant="outline" style={s.pairItem} onPress={() => setSelectedKey(invoiceKey(inv))} />
        ))}
      </Card>
    );
  };

  const renderDetail = inv => {
    const { total, paid, due, isPaid } = getInvoiceAmounts(inv);
    const charge = getInvoiceChargeInfo(inv);
    const rapido = isRapidoInvoice(inv);
    const slab = getRapidoSlab(inv);
    const { gstPct, gst, base } = getGstSplit(inv);
    const status = statusOf(inv);
    const vehicle = inv.vehicleRegistration || driver.vehicle?.registration;
    const text = value => cleanText(value || '');
    return (
      <>
        <Pill text={status.text} tone={status.tone} />
        <Text style={[type.strong, s.note]}>{chargeName(inv)}</Text>
        <Text style={type.small}>{cleanText(charge.detail)}</Text>
        <Text style={type.small}>{cleanText(inv.notes || `${vehicle || ''} · ${inv.period || inv.invoiceDate || ''}`)}</Text>

        <Row label={tx('Invoice date', 'चालान तारीख')} value={formatShortDate(inv.invoiceDate || inv.date)} />
        <Row label={tx('Due date', 'आखिरी तारीख')} value={formatShortDate(inv.dueDate || inv.invoiceDate)} />
        <Row label={tx('Billed to', 'किसके नाम')} value={text(inv.driverName || inv.customerName || driver.name)} />
        <Row label={tx('Mobile', 'मोबाइल')} value={text(inv.driverPhone || driver.phone)} />
        <Row label={tx('Driver ID', 'ड्राइवर ID')} value={text(inv.driverId || driver.id)} />
        {driver.kyc?.address ? <Row label={tx('Address', 'पता')} value={text(driver.kyc?.address)} /> : null}
        <Row label={t('vehicleLabel')} value={text(vehicle)} />
        <Row label={tx('Model', 'मॉडल')} value={text(inv.vehicleModel || driver.vehicle?.model)} />
        <Row label={tx('Agreement', 'एग्रीमेंट')} value={text(inv.leaseNumber)} />
        <Row label={tx('Period', 'अवधि')} value={text(inv.period || inv.invoiceDate)} />

        {rapido ? (
          <>
            <Text style={[type.heading, s.section]}>{tx('Rapido earnings', 'रैपिडो कमाई')}</Text>
            <Text style={type.small}>{cleanText(slab.label)}{slab.trips > 0 ? ` · ${slab.trips} ${tx('trips', 'ट्रिप')}` : ''}</Text>
            <Row label={tx('Total earnings', 'कुल कमाई')} value={money(slab.gross)} />
            <Row label={`${tx('Your share', 'आपका हिस्सा')} (${slab.driverPct}%)`} value={money(slab.driverShare)} valueColor={colors.green} />
            <Row label={`Sikhar (${slab.sikharPct}%)`} value={money(slab.sikharShare)} />
          </>
        ) : null}

        <Text style={[type.heading, s.section]}>{tx('Amount', 'राशि')}</Text>
        {!rapido ? (
          <>
            <Row label={tx('Rental price (base)', 'मूल किराया')} value={money(base)} />
            <Row label={`GST (${gstPct}%)`} value={`+ ${money(gst)}`} />
          </>
        ) : null}
        <Row label={t('totalPayableSikhar')} value={money(total)} />
        <Row label={t('amountPaid')} value={money(paid)} valueColor={colors.green} />
        {!isPaid && due > 0 ? <Row label={t('balancePayable')} value={money(due)} valueColor={colors.red} /> : null}
        {isPaid && inv.paymentMethod ? <Row label={tx('Paid by', 'भुगतान का तरीका')} value={text(inv.paymentMethod)} /> : null}
        <Text style={[type.small, s.note]}>{taxNote(inv)}</Text>

        {invoiceActions(inv, (
          <Button title={tx('Download PDF', 'PDF डाउनलोड करें')} variant="outline" loading={sharing} style={s.pairItem} onPress={() => downloadPdf(inv)} />
        ))}
      </>
    );
  };

  const paymentSheet = <PaymentSheet invoice={payTarget} onClose={() => setPayTarget(null)} />;

  const rate = leaseRate();
  // Free-text rates can be too long for half a panel, where they would be cut off.
  const longRate = rate.value.length > 14;

  const hero = (
    <Pressable accessibilityRole="button" onPress={() => choose('pending')} style={({ pressed }) => pressed && s.pressed}>
      <Text style={[type.small, s.heroSoft]}>{tx('To pay', 'देना बाकी')}</Text>
      <Text style={[type.display, s.heroAmount]}>{money(totalOutstanding)}</Text>
      <Text style={[type.body, s.heroSoft]}>
        {totalOutstanding > 0
          ? `${t('paymentDue')} · ${tx(`${pending.length} unpaid invoice${pending.length === 1 ? '' : 's'}`, `${pending.length} चालान बकाया`)}`
          : t('allCleared')}
      </Text>
    </Pressable>
  );

  return (
    <Screen hero={hero}>
      <StatGrid>
        <StatCard
          label={tx('Total paid', 'कुल भुगतान')}
          value={money(totalPaid)}
          hint={tx(`${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`, `${invoices.length} चालान`)}
          onPress={() => choose('all')}
        />
        {longRate ? null : <StatCard label={tx('Lease rate', 'लीज़ रेट')} value={rate.value} hint={rate.hint} />}
      </StatGrid>
      {longRate ? (
        <Card title={tx('Lease rate', 'लीज़ रेट')}>
          <Text style={type.strong}>{rate.value}</Text>
          {rate.hint ? <Text style={type.small}>{rate.hint}</Text> : null}
        </Card>
      ) : null}

      {summary ? renderToday() : null}

      <SectionTitle title={tx('Your invoices', 'आपके चालान')} />
      <Chips
        value={filter}
        onChange={choose}
        options={[
          { value: 'all', label: `${tx('All', 'सभी')} (${invoices.length})` },
          { value: 'pending', label: `${tx('Pending', 'बकाया')} (${pending.length})` },
          { value: 'today', label: `${tx('Today', 'आज')} (${todayInvoices.length})` }
        ]}
      />
      {list.slice(0, limit).map(renderInvoice)}
      {list.length === 0 ? <Empty text={tx('No invoices here', 'यहाँ कोई चालान नहीं')} icon="file-text" /> : null}
      {list.length > limit ? <Button title={tx('Show more', 'और देखें')} variant="outline" onPress={() => setLimit(limit + PAGE)} /> : null}

      <Sheet
        visible={Boolean(selected)}
        title={selected ? cleanText(selected.invoiceNumber || selected.id) : ''}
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
  pressed: { opacity: 0.7 },
  heroSoft: { color: colors.onNavySoft },
  heroAmount: { color: colors.onNavy, marginVertical: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  total: { marginTop: space.md, fontVariant: ['tabular-nums'] },
  note: { marginTop: space.sm },
  due: { color: colors.red },
  section: { marginTop: space.xl },
  actions: { gap: space.sm, marginTop: space.lg },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pairItem: { flexGrow: 1 }
});
