import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chips, Empty, Field, FilterTabs, MoneyRow, Notice, Pill, Row, Screen, Sheet, StatCard, StatGrid, callPhone } from '../components/ui';
import { showMessage, unconfirmedText } from '../components/PaymentSheet';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { topupWalletDemo } from '../services/api';
import { colors, onNavyTones, space, type } from '../theme';
import { cleanText, dedupeDriverTransactions, formatInr, formatLedgerDate, parseNumericAmount } from '../utils/driverPortalUtils';

const PAGE = 20;
const PRESETS = ['500', '1000', '2000', '5000'];

const isCreditTx = item => cleanText(item.amount).startsWith('+') || String(item.category || '').toLowerCase() === 'credit';

export default function WalletScreen() {
  const { driver, refresh } = useDriver();
  const { t, tx } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState('1000');
  const [topupMode, setTopupMode] = useState('UPI');
  const [topupUpiId, setTopupUpiId] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const wallet = driver.wallet || {};
  const balance = Number(wallet.spendableBalance || 0);
  const postedBalance = Number(wallet.postedBalance ?? balance);
  const minimum = Number(wallet.lowBalanceThreshold || 500);
  const isNegative = balance < 0;
  const isLow = balance < minimum;

  const transactions = dedupeDriverTransactions({
    transactionHistory: wallet.transactionHistory,
    recentTransactions: wallet.recentTransactions
  });
  const sum = items => items.reduce((total, item) => total + Math.abs(parseNumericAmount(cleanText(item.amount))), 0);
  const added = transactions.filter(isCreditTx);
  const spent = transactions.filter(item => !isCreditTx(item));

  const search = query.trim().toLowerCase();
  const filtered = (filter === 'credits' ? added : filter === 'debits' ? spent : transactions).filter(item => (
    !search || `${item.type || ''} ${item.method || ''} ${item.date || ''} ${item.amount || ''} ${item.status || ''}`.toLowerCase().includes(search)
  ));
  const parsedAmount = Math.round(Number(topupAmount) * 100) / 100;
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= 100000;

  const openTopup = () => {
    setTopupAmount('1000');
    setTopupMode('UPI');
    setTopupUpiId('');
    setTopupOpen(true);
  };

  const closeTopup = () => {
    if (lock.current) return;
    setTopupOpen(false);
  };

  const submitTopup = async () => {
    if (lock.current || !driver?.id) return;
    if (!validAmount) {
      showMessage(
        tx('Invalid amount', 'गलत राशि'),
        tx('Enter an amount between ₹1 and ₹1,00,000.', '₹1 से ₹1,00,000 के बीच राशि दर्ज करें।')
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    let title = tx('Money added (Demo)', 'पैसे जमा हो गए (डेमो)');
    let message = '';
    let done = false;
    try {
      const res = await topupWalletDemo(driver.id, {
        amount: parsedAmount,
        paymentMode: topupMode,
        upiId: topupMode === 'UPI' ? topupUpiId.trim() : ''
      });
      message = res.message || formatInr(parsedAmount);
      done = true;
      await refresh();
    } catch (err) {
      const lost = err.status === 0;
      title = lost ? tx('Payment not confirmed', 'भुगतान की पुष्टि नहीं हुई') : tx('Top-up failed', 'भुगतान नहीं हुआ');
      message = lost ? unconfirmedText(tx) : err.message;
      if (lost) refresh();
    }
    lock.current = false;
    setBusy(false);
    if (done) setTopupOpen(false);
    showMessage(title, cleanText(message));
  };

  return (
    <Screen
      hero={
        <>
          <View style={s.between}>
            <Text style={s.soft}>{t('walletBalance')}</Text>
            <Pill
              onNavy
              tone={isNegative ? 'red' : isLow ? 'amber' : 'green'}
              text={isNegative ? tx('Below zero', 'माइनस में') : isLow ? tx('Low balance', 'कम बैलेंस') : tx('Good balance', 'बैलेंस ठीक है')}
            />
          </View>
          <Text style={[s.balance, isNegative && { color: onNavyTones.red }]} numberOfLines={1} adjustsFontSizeToFit>{formatInr(balance)}</Text>
          <Text style={s.soft}>{tx(`Keep at least ${formatInr(minimum)}`, `कम से कम ${formatInr(minimum)} रखें`)}</Text>
          {postedBalance !== balance ? <Text style={s.soft}>{tx('Posted balance', 'दर्ज बैलेंस')}: {formatInr(postedBalance)}</Text> : null}
        </>
      }
    >
      <View style={s.actions}>
        <Button
          title={tx('Add money (UPI / Razorpay)', 'पैसे जोड़ें (UPI / Razorpay)')}
          icon="add-circle-outline"
          onPress={openTopup}
        />
        <Button
          variant="outline"
          title={tx('Call the hub to add money', 'पैसे जमा करने के लिए हब को कॉल करें')}
          icon="call-outline"
          onPress={() => callPhone(HUB_PHONE)}
        />
      </View>

      <StatGrid>
        <StatCard label={tx('Money added', 'जमा पैसा')} value={formatInr(sum(added))} valueColor={colors.green} />
        <StatCard label={tx('Money spent', 'खर्च पैसा')} value={formatInr(sum(spent))} />
      </StatGrid>

      <FilterTabs
        value={filter}
        onChange={next => { setFilter(next); setLimit(PAGE); }}
        options={[
          { value: 'all', label: tx('All', 'सभी') },
          { value: 'credits', label: tx('Added', 'जमा') },
          { value: 'debits', label: tx('Spent', 'खर्च') }
        ]}
      />
      {transactions.length > PAGE ? (
        <Field
          label={tx('Search', 'खोजें')}
          value={query}
          onChangeText={text => { setQuery(text); setLimit(PAGE); }}
          autoCorrect={false}
        />
      ) : null}
      {filtered.length === 0 ? <Empty text={tx('No transactions found', 'कोई लेन-देन नहीं मिला')} /> : (
        <Card style={s.list}>
          {filtered.slice(0, limit).map((item, index, shown) => {
            const credit = isCreditTx(item);
            const status = cleanText(item.status || '');
            return (
              <MoneyRow
                key={item.id || `${index}-${item.date}`}
                icon={credit ? 'arrow-down' : 'arrow-up'}
                tone={credit ? 'green' : 'gray'}
                title={cleanText(item.type || tx('Wallet entry', 'वॉलेट एंट्री'))}
                subtitle={[formatLedgerDate(item.date), cleanText(item.method || '')].filter(Boolean).join(' • ')}
                amount={cleanText(item.amount || '')}
                amountColor={credit ? colors.green : colors.ink}
                note={/^(completed|success|paid)/i.test(status) ? '' : status}
                last={index === shown.length - 1}
              />
            );
          })}
        </Card>
      )}
      {filtered.length > limit ? <Button title={tx('Show more', 'और देखें')} variant="outline" onPress={() => setLimit(limit + PAGE)} /> : null}

      <Sheet
        visible={topupOpen}
        title={tx('Add money (UPI / Razorpay)', 'पैसे जोड़ें (UPI / Razorpay)')}
        onClose={closeTopup}
      >
        <Notice
          tone="amber"
          text={tx(
            'This is a demo UPI / Razorpay checkout. No real money is cut right now, and funds credit immediately.',
            'यह डेमो UPI / Razorpay भुगतान है। अभी असली पैसे नहीं कटेंगे, और राशि तुरंत वॉलेट में जुड़ जाएगी।'
          )}
        />
        <Row label={t('walletBalance')} value={formatInr(balance)} last />
        <Chips
          label={tx('Quick amount', 'जल्दी राशि चुनें')}
          value={PRESETS.includes(String(topupAmount).trim()) ? String(topupAmount).trim() : ''}
          onChange={setTopupAmount}
          options={PRESETS.map(val => ({ value: val, label: `+₹${Number(val).toLocaleString('en-IN')}` }))}
        />
        <Field
          label={tx('Amount (₹)', 'राशि (₹)')}
          value={topupAmount}
          onChangeText={setTopupAmount}
          keyboardType="numeric"
          placeholder="1000"
        />
        <Chips
          label={tx('Pay by', 'भुगतान का तरीका')}
          value={topupMode}
          onChange={setTopupMode}
          options={[
            { value: 'UPI', label: 'UPI' },
            { value: 'Card', label: tx('Card', 'कार्ड') },
            { value: 'NetBanking', label: tx('Net banking', 'नेट बैंकिंग') }
          ]}
        />
        {topupMode === 'UPI' ? (
          <Field
            label={tx('UPI ID (Optional)', 'UPI आईडी (वैकल्पिक)')}
            value={topupUpiId}
            onChangeText={setTopupUpiId}
            placeholder="name@okaxis"
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : null}
        <Button
          title={`${tx('Demo add', 'डेमो जमा करें')} ${validAmount ? formatInr(parsedAmount) : '₹0'} (${topupMode})`}
          icon="card-outline"
          loading={busy}
          disabled={!validAmount}
          onPress={submitTopup}
        />
      </Sheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  actions: { gap: space.sm },
  soft: { ...type.small, color: colors.onNavySoft },
  balance: { ...type.display, color: colors.onNavy },
  list: { paddingVertical: space.xs }
});
