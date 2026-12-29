import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PaymentSheet from '../components/PaymentSheet';
import {
  Button, Card, Chips, Empty, Field, MoneyRow, Pill, Row, Screen, SectionTitle, StatCard, StatGrid, callPhone
} from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, space, type } from '../theme';
import {
  cleanText, dedupeDriverTransactions, formatInr, formatLedgerDate, formatShortDate,
  parseDealDailyRate, parseEscrowAmount, parseNumericAmount
} from '../utils/driverPortalUtils';
import { getInvoiceAmounts, invoiceKey } from '../utils/invoicePdf';

const PAGE = 20;

const isCreditTx = item => cleanText(item.amount).startsWith('+') || String(item.category || '').toLowerCase() === 'credit';

export default function WalletScreen({ navigation }) {
  const { driver, summary } = useDriver();
  const { t, tx } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [payTarget, setPayTarget] = useState(null);

  const wallet = driver.wallet || {};
  const deal = driver.deal || {};
  const vehicle = driver.vehicle || {};

  const pendingInvoices = (summary?.invoices || driver.invoices || []).filter(inv => {
    const { due } = getInvoiceAmounts(inv);
    return inv.status !== 'Paid' && inv.status !== 'Waived' && due > 0;
  });

  const transactions = dedupeDriverTransactions({
    transactionHistory: wallet.transactionHistory,
    recentTransactions: wallet.recentTransactions
  });

  let totalCredits = 0;
  let totalDebits = 0;
  let creditCount = 0;
  let debitCount = 0;
  for (const item of transactions) {
    const value = Math.abs(parseNumericAmount(cleanText(item.amount)));
    if (isCreditTx(item)) {
      totalCredits += value;
      creditCount += 1;
    } else {
      totalDebits += value;
      debitCount += 1;
    }
  }
  const volume = totalCredits + totalDebits;
  const creditPct = volume > 0 ? Math.round((totalCredits / volume) * 100) : 50;
  const spentPct = totalCredits > 0
    ? Math.min(100, Math.round((totalDebits / totalCredits) * 100))
    : totalDebits > 0 ? 100 : 0;

  const search = query.trim().toLowerCase();
  const filtered = transactions.filter(item => {
    if (filter === 'credits' && !isCreditTx(item)) return false;
    if (filter === 'debits' && isCreditTx(item)) return false;
    if (!search) return true;
    return `${item.type || ''} ${item.method || ''} ${item.date || ''} ${item.amount || ''} ${item.status || ''}`.toLowerCase().includes(search);
  });

  const balance = Number(wallet.spendableBalance || 0);
  const postedBalance = Number(wallet.postedBalance ?? balance);
  const lowThreshold = Number(wallet.lowBalanceThreshold || 500);
  const pendingLeases = Array.isArray(wallet.pendingLeases) ? wallet.pendingLeases : [];
  const invoiceDueTotal = pendingInvoices.reduce((sum, inv) => sum + getInvoiceAmounts(inv).due, 0);
  const leaseDueTotal = Math.max(Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0), invoiceDueTotal);
  const deposit = parseEscrowAmount(wallet, deal);
  const depositDues = Number(wallet.pendingDepositDues || 0);
  const hasDepositInvoice = pendingInvoices.some(inv => inv.source === 'escrow-deposit');
  const pendingToAdmin = Math.max(leaseDueTotal, balance < 0 ? Math.abs(balance) : 0) + (hasDepositInvoice ? 0 : depositDues);
  const dailyRate = parseDealDailyRate(deal);
  const runwayDays = dailyRate > 0 && balance > 0 ? Math.floor(balance / dailyRate) : null;
  const isNegative = balance < 0;
  const isHealthy = !isNegative && pendingToAdmin <= 0 && balance >= lowThreshold;
  const reserve = formatInr(lowThreshold);

  const invoiceType = inv => {
    if (inv.source === 'escrow-deposit') return t('securityDeposit');
    if (inv.source === 'rapido-sharing') return tx('Rapido Share', 'रैपिडो हिस्सा');
    return tx('Daily Lease', 'रोज़ का लीज़');
  };

  const entries = count => tx(`${count} ${count === 1 ? 'entry' : 'entries'}`, `${count} एंट्री`);

  const choose = next => {
    setFilter(next);
    setLimit(PAGE);
  };

  return (
    <Screen
      hero={
        <>
          <View style={s.between}>
            <Text style={s.heroText}>{t('walletBalance')}</Text>
            <Pill
              tone={isNegative ? 'red' : isHealthy ? 'green' : 'amber'}
              text={isNegative ? tx('Negative balance', 'माइनस बैलेंस') : isHealthy ? tx('Good balance', 'बैलेंस ठीक है') : tx('Low balance', 'कम बैलेंस')}
            />
          </View>
          <Text style={s.balance} numberOfLines={1} adjustsFontSizeToFit>{formatInr(balance)}</Text>
          <Text style={s.heroText}>
            {isNegative
              ? tx('Add money to clear the negative balance', 'माइनस बैलेंस हटाने के लिए पैसे जमा करें')
              : runwayDays !== null
                ? tx(`Enough for about ${runwayDays} day${runwayDays === 1 ? '' : 's'} of rent`, `लगभग ${runwayDays} दिन के किराए के लिए काफ़ी`)
                : balance === 0
                  ? tx('No money in your wallet', 'वॉलेट में पैसा नहीं है')
                  : tx('Money available in your wallet', 'आपके वॉलेट में उपलब्ध पैसा')}
          </Text>
          {postedBalance !== balance ? <Text style={s.heroText}>{tx('Posted balance', 'दर्ज बैलेंस')}: {formatInr(postedBalance)}</Text> : null}
        </>
      }
    >
      <StatGrid>
        <StatCard
          label={t('pendingToAdmin')}
          value={formatInr(pendingToAdmin)}
          valueColor={pendingToAdmin > 0 ? colors.red : colors.green}
          hint={pendingToAdmin <= 0
            ? t('allCleared')
            : pendingInvoices.length > 0
              ? tx(`${pendingInvoices.length} unpaid invoice${pendingInvoices.length === 1 ? '' : 's'}`, `${pendingInvoices.length} बकाया चालान`)
              : t('paymentDue')}
        />
        <StatCard label={t('securityDeposit')} value={formatInr(deposit)} hint={`${tx('Minimum balance', 'कम से कम बैलेंस')} ${reserve}`} />
        <StatCard label={tx('Money added', 'जमा पैसा')} value={`+${formatInr(totalCredits)}`} valueColor={colors.green} hint={`${entries(creditCount)} · ${creditPct}%`} />
        <StatCard label={t('totalMoneySpent')} value={formatInr(totalDebits)} hint={`${entries(debitCount)} · ${tx(`${spentPct}% used`, `${spentPct}% खर्च`)}`} />
      </StatGrid>

      {leaseDueTotal > 0 || depositDues > 0 || pendingInvoices.length > 0 ? (
        <Card title={tx('To pay', 'देना बाकी')} right={<Text style={s.due}>{formatInr(Math.max(leaseDueTotal, depositDues))}</Text>}>
          {pendingInvoices.length > 0
            ? pendingInvoices.slice(0, PAGE).map((inv, index) => (
              <View key={invoiceKey(inv) || index} style={s.pending}>
                <View style={s.between}>
                  <Text style={[type.strong, s.flex]}>{cleanText(inv.invoiceNumber || inv.id)}</Text>
                  <Text style={type.amount}>{formatInr(getInvoiceAmounts(inv).due)}</Text>
                </View>
                <Text style={type.small}>{[invoiceType(inv), cleanText(inv.vehicleRegistration || '')].filter(Boolean).join(' · ')}</Text>
                <Button title={tx('Demo online payment', 'डेमो ऑनलाइन भुगतान')} style={s.gap} onPress={() => setPayTarget(inv)} />
              </View>
            ))
            : pendingLeases.map((lease, index) => (
              <Row
                key={lease.invoiceNumber || lease.leaseId || index}
                label={cleanText([lease.invoiceNumber || lease.leaseNumber || lease.leaseId, lease.vehicleRegistration].filter(Boolean).join(' · '))}
                value={formatInr(lease.pendingAmount)}
                valueColor={colors.red}
              />
            ))}
          {pendingInvoices.length > PAGE ? (
            <Button title={tx('See all invoices', 'सभी चालान देखें')} variant="outline" style={s.gap} onPress={() => navigation.navigate('Invoices')} />
          ) : null}
        </Card>
      ) : null}

      <Card title={tx('Add money or pay dues', 'पैसे जमा करें या बकाया दें')} subtitle={tx('To add money to your wallet, call the hub.', 'वॉलेट में पैसे जमा करने के लिए हब को कॉल करें।')}>
        <Button title={tx('Call the hub', 'हब को कॉल करें')} icon="phone" variant="outline" onPress={() => callPhone(HUB_PHONE)} />
      </Card>

      <Card title={tx('Lease and deposit', 'लीज़ और डिपॉज़िट')} right={deal.leaseStatus ? <Pill text={cleanText(deal.leaseStatus)} tone="green" /> : null}>
        <Row label={tx('Plan and rate', 'प्लान और रेट')} value={cleanText([deal.type, deal.rate || tx('Not assigned', 'तय नहीं')].filter(Boolean).join(' · '))} />
        <Row label={t('vehicleLabel')} value={cleanText(vehicle.registration || '') || t('unassigned')} />
        {deal.startDate || deal.endDate ? <Row label={tx('Term', 'अवधि')} value={`${formatShortDate(deal.startDate)} – ${formatShortDate(deal.endDate)}`} /> : null}
        <Row label={t('securityDeposit')} value={cleanText(deal.deposit || formatInr(deposit))} />
        <Row label={tx('Minimum balance', 'कम से कम बैलेंस')} value={reserve} last />
      </Card>

      <SectionTitle title={tx('Transactions', 'लेन-देन')} />
      <Field
        label={tx('Search', 'खोजें')}
        placeholder={tx('Invoice, vehicle, UPI ref…', 'चालान, वाहन, UPI नंबर…')}
        value={query}
        onChangeText={text => { setQuery(text); setLimit(PAGE); }}
        autoCorrect={false}
      />
      <Chips
        value={filter}
        onChange={choose}
        options={[
          { value: 'all', label: `${tx('All', 'सभी')} (${transactions.length})` },
          { value: 'credits', label: `${tx('Added', 'जमा')} (${creditCount})` },
          { value: 'debits', label: `${tx('Spent', 'खर्च')} (${debitCount})` }
        ]}
      />
      {filtered.length === 0 ? <Empty text={tx('No transactions found', 'कोई लेन-देन नहीं मिला')} /> : (
        <Card>
          {filtered.slice(0, limit).map((item, index, shown) => {
            const credit = isCreditTx(item);
            return (
              <MoneyRow
                key={item.id || `${index}-${item.date}`}
                icon={credit ? 'arrow-down-left' : 'arrow-up-right'}
                tone={credit ? 'green' : 'gray'}
                title={cleanText(item.type || tx('Wallet entry', 'वॉलेट एंट्री'))}
                subtitle={[formatLedgerDate(item.date), cleanText(item.method || '')].filter(Boolean).join(' · ')}
                amount={cleanText(item.amount || '')}
                amountColor={credit ? colors.green : colors.ink}
                note={cleanText(item.status || '')}
                last={index === shown.length - 1}
              />
            );
          })}
        </Card>
      )}
      {filtered.length > limit ? <Button title={tx('Show more', 'और देखें')} variant="outline" onPress={() => setLimit(limit + PAGE)} /> : null}

      <PaymentSheet invoice={payTarget} onClose={() => setPayTarget(null)} />
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  heroText: { ...type.body, color: colors.onNavySoft },
  balance: { ...type.display, color: colors.onNavy, marginVertical: space.xs },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  due: { ...type.heading, color: colors.red },
  pending: { paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  gap: { marginTop: space.md }
});
