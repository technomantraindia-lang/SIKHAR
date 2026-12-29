import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Empty, Field, FilterTabs, MoneyRow, Pill, Screen, StatCard, StatGrid, callPhone } from '../components/ui';
import { HUB_PHONE } from '../config';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, onNavyTones, space, type } from '../theme';
import { cleanText, dedupeDriverTransactions, formatInr, formatLedgerDate, parseNumericAmount } from '../utils/driverPortalUtils';

const PAGE = 20;

const isCreditTx = item => cleanText(item.amount).startsWith('+') || String(item.category || '').toLowerCase() === 'credit';

export default function WalletScreen() {
  const { driver } = useDriver();
  const { t, tx } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);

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
      <Button title={tx('Call the hub to add money', 'पैसे जमा करने के लिए हब को कॉल करें')} icon="call" onPress={() => callPhone(HUB_PHONE)} />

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
    </Screen>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  soft: { ...type.small, color: colors.onNavySoft },
  balance: { ...type.display, color: colors.onNavy },
  list: { paddingVertical: space.xs }
});
