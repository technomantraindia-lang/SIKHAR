import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Action, ActionRow, Button, Card, Empty, Icon, MoneyRow, Pill, Plate, Row, Screen, StatCard, StatGrid, TextButton
} from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { colors, space, type } from '../theme';
import {
  cleanText, dedupeDriverTransactions, formatInr, formatLedgerDate, formatShortDate,
  parseDealDailyRate, parseEscrowAmount
} from '../utils/driverPortalUtils';

const CHECKS = [
  { key: 'tyres', en: 'Tyres and air pressure', hi: 'टायर और हवा' },
  { key: 'brakes', en: 'Brakes and handbrake', hi: 'ब्रेक और हैंडब्रेक' },
  { key: 'lights', en: 'Headlights and indicators', hi: 'हेडलाइट और इंडिकेटर' },
  { key: 'battery', en: 'Battery / CNG level', hi: 'बैटरी / CNG लेवल' },
  { key: 'cleanliness', en: 'Clean cabin', hi: 'साफ़ केबिन' }
];

const balanceDue = invoice => Number(
  invoice.balanceDue !== undefined
    ? invoice.balanceDue
    : Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.amountPaid || 0))
);

export default function HomeScreen({ navigation }) {
  const { driver, summary } = useDriver();
  const { t, tx } = useLanguage();
  const [checklist, setChecklist] = useState({});
  const [checklistOpen, setChecklistOpen] = useState(false);

  const todayVehicle = driver.todayVehicle;
  const isTodaySwapped = Boolean(todayVehicle?.registration);
  const vehicle = (isTodaySwapped ? todayVehicle : driver.vehicle) || {};
  const deal = driver.deal || {};
  const wallet = driver.wallet || {};
  const activeLease = summary?.activeLease || null;
  const todayInvoices = summary?.todayInvoices || [];
  const todayDate = summary?.todayDate ? formatShortDate(summary.todayDate) : tx('Today', 'आज');

  const spendable = Number(wallet.spendableBalance || 0);
  const isNegative = spendable < 0;
  const dailyRate = parseDealDailyRate(deal);
  const runwayDays = dailyRate > 0 && spendable > 0 ? Math.floor(spendable / dailyRate) : null;
  const deposit = parseEscrowAmount(wallet, deal);

  const allInvoices = summary?.invoices || driver.invoices || [];
  const pendingInvoices = allInvoices.filter(
    invoice => invoice.status !== 'Paid' && invoice.status !== 'Waived' && balanceDue(invoice) > 0
  );
  const pendingCount = pendingInvoices.length;
  const pendingInvoiceDue = pendingInvoices.reduce((sum, invoice) => sum + balanceDue(invoice), 0);
  const leaseDues = Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0);
  const depositDues = Number(wallet.pendingDepositDues ?? activeLease?.depositPending ?? 0);
  const hasDepositInvoice = pendingInvoices.some(invoice => invoice.source === 'escrow-deposit');
  const pendingToAdmin =
    Math.max(leaseDues, pendingInvoiceDue, isNegative ? Math.abs(spendable) : 0) + (hasDepositInvoice ? 0 : depositDues);

  const recent = dedupeDriverTransactions({
    transactionHistory: wallet.transactionHistory,
    recentTransactions: wallet.recentTransactions
  }).slice(0, 5);

  const checkedCount = CHECKS.filter(item => checklist[item.key]).length;
  const allChecked = checkedCount === CHECKS.length;

  const statusText = driver.status === 'On Duty' ? t('onDuty')
    : driver.status === 'Off Duty' ? t('offDuty')
      : cleanText(driver.status || '');

  const invoiceStatus = status => (
    status === 'Paid' ? tx('Paid', 'भुगतान हो गया')
      : status === 'Waived' ? tx('Waived', 'माफ़')
        : status === 'Pending' ? tx('Pending', 'बकाया')
          : cleanText(status || '')
  );

  return (
    <Screen
      hero={
        <>
          <Text style={s.welcome}>{t('welcomeBack')},</Text>
          <Text style={s.name}>{driver.name || tx('Driver', 'ड्राइवर')}</Text>
          <View style={s.heroVehicle}>
            {vehicle.registration ? <Plate number={vehicle.registration} /> : null}
            <Text style={s.heroText}>{vehicle.registration ? cleanText(vehicle.model || '') : tx('No vehicle assigned yet', 'अभी कोई गाड़ी नहीं मिली है')}</Text>
          </View>
          <View style={s.pills}>
            {statusText ? <Pill text={statusText} tone={driver.status === 'On Duty' ? 'green' : 'gray'} /> : null}
            {isTodaySwapped ? <Pill text={tx("Today's replacement car", 'आज बदली गाड़ी')} tone="amber" /> : null}
            {summary?.todayOnLeave ? <Pill text={tx('On leave today, no rent cut', 'आज छुट्टी, किराया नहीं कटेगा')} tone="green" /> : null}
          </View>
        </>
      }
    >
      <MaintenanceBanner driver={driver} onPress={() => navigation.navigate('Support')} />

      <StatGrid>
        <StatCard
          label={t('walletBalance')}
          value={formatInr(spendable)}
          valueColor={isNegative ? colors.red : colors.ink}
          hint={isNegative
            ? tx('Below zero. Please recharge.', 'बैलेंस माइनस में है। रिचार्ज करें।')
            : runwayDays !== null
              ? tx(`Covers about ${runwayDays} day${runwayDays === 1 ? '' : 's'} of lease`, `लगभग ${runwayDays} दिन का किराया`)
              : tx('Available balance', 'उपलब्ध बैलेंस')}
          onPress={() => navigation.navigate('Wallet')}
        />
        <StatCard
          label={t('pendingToAdmin')}
          value={formatInr(pendingToAdmin)}
          valueColor={pendingToAdmin > 0 ? colors.red : colors.green}
          hint={pendingCount > 0
            ? tx(`${pendingCount} unpaid invoice${pendingCount === 1 ? '' : 's'}`, `${pendingCount} बकाया चालान`)
            : pendingToAdmin > 0 ? t('paymentDue') : t('allCleared')}
          onPress={() => navigation.navigate(pendingCount > 0 ? 'Invoices' : 'Wallet')}
        />
      </StatGrid>
      {pendingCount > 0 ? <Button title={tx('Pay dues', 'बकाया चुकाएँ')} onPress={() => navigation.navigate('Invoices')} /> : null}

      <ActionRow>
        <Action icon="calendar" label={tx('Apply leave', 'छुट्टी लें')} onPress={() => navigation.navigate('Leaves')} />
        <Action icon="truck" label={tx('My vehicle', 'मेरी गाड़ी')} onPress={() => navigation.navigate('Leases')} />
        <Action icon="user" label={t('profile')} onPress={() => navigation.navigate('Profile')} />
        <Action icon="tool" label={tx('Help', 'सहायता')} onPress={() => navigation.navigate('Support')} />
      </ActionRow>

      <Card
        title={t('todaysInvoices')}
        subtitle={todayDate}
        right={<TextButton title={tx('See all', 'सभी देखें')} onPress={() => navigation.navigate('Invoices')} />}
      >
        {todayInvoices.length ? todayInvoices.map((invoice, index) => (
          <MoneyRow
            key={invoice.id || invoice.invoiceNumber || index}
            title={invoice.invoiceNumber || invoice.id}
            subtitle={[invoice.dealType || invoice.category, formatShortDate(invoice.invoiceDate)].filter(Boolean).join(' · ')}
            amount={formatInr(invoice.totalAmount)}
            note={invoiceStatus(invoice.status)}
            noteColor={invoice.status === 'Paid' || invoice.status === 'Waived' ? colors.green : colors.red}
            last={index === todayInvoices.length - 1}
          />
        )) : (
          <Empty
            icon="file-text"
            text={summary
              ? tx('No invoice for today yet.', 'आज का कोई चालान अभी नहीं है।')
              : tx('Not loaded yet. Pull down to refresh.', 'अभी लोड नहीं हुआ। नीचे खींचकर रिफ़्रेश करें।')}
          />
        )}
      </Card>

      <Card
        title={tx('Check vehicle before trip', 'ट्रिप से पहले गाड़ी जाँचें')}
        subtitle={allChecked
          ? tx('All checks done.', 'सभी जाँच पूरी।')
          : tx(`${CHECKS.length - checkedCount} left to check.`, `${CHECKS.length - checkedCount} जाँच बाकी।`)}
        right={<Pill text={`${checkedCount}/${CHECKS.length}`} tone={allChecked ? 'green' : 'amber'} />}
      >
        {checklistOpen ? CHECKS.map(item => {
          const checked = Boolean(checklist[item.key]);
          return (
            <Pressable
              key={item.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => setChecklist(previous => ({ ...previous, [item.key]: !previous[item.key] }))}
              style={s.check}
            >
              <Icon name={checked ? 'check-square' : 'square'} size={24} color={checked ? colors.green : colors.muted} />
              <Text style={s.checkText}>{tx(item.en, item.hi)}</Text>
            </Pressable>
          );
        }) : null}
        <Button
          title={checklistOpen ? tx('Hide list', 'सूची छिपाएँ') : tx('Open checklist', 'सूची खोलें')}
          variant="outline"
          onPress={() => setChecklistOpen(!checklistOpen)}
        />
      </Card>

      <Card
        title={tx('Recent wallet activity', 'वॉलेट का हाल का लेन-देन')}
        right={<TextButton title={tx('Open wallet', 'वॉलेट खोलें')} onPress={() => navigation.navigate('Wallet')} />}
      >
        {recent.length ? recent.map((entry, index) => {
          const amount = cleanText(entry.amount);
          const isCredit = amount.startsWith('+') || String(entry.category || '').toLowerCase() === 'credit';
          return (
            <MoneyRow
              key={entry.id || index}
              icon={isCredit ? 'arrow-down-left' : 'arrow-up-right'}
              tone={isCredit ? 'green' : 'gray'}
              title={cleanText(entry.type || tx('Transaction', 'लेन-देन'))}
              subtitle={formatLedgerDate(entry.date)}
              amount={amount}
              amountColor={isCredit ? colors.green : colors.ink}
              note={cleanText(entry.status || '')}
              last={index === recent.length - 1}
            />
          );
        }) : <Empty icon="clock" text={tx('No transactions yet.', 'अभी कोई लेन-देन नहीं।')} />}
      </Card>

      <Card title={tx('Lease plan', 'लीज़ प्लान')} right={activeLease ? <Pill text={tx('Active', 'चालू')} tone="green" /> : null}>
        {activeLease?.leaseNumber ? <Row label={tx('Lease number', 'लीज़ नंबर')} value={activeLease.leaseNumber} /> : null}
        <Row label={tx('Plan', 'प्लान')} value={[activeLease?.dealType || deal.type, cleanText(deal.rate || '')].filter(Boolean).join(' · ')} />
        {activeLease ? <Row label={tx('Term', 'अवधि')} value={`${formatShortDate(activeLease.startDate)} – ${formatShortDate(activeLease.endDate)}`} /> : null}
        <Row label={t('securityDeposit')} value={deposit > 0 ? formatInr(deposit) : ''} />
        <Row label={tx('Driver ID', 'ड्राइवर ID')} value={driver.id} last />
      </Card>
    </Screen>
  );
}

function MaintenanceBanner({ driver, onPress }) {
  const { t, tx } = useLanguage();
  const todayVehicle = driver.todayVehicle;
  const isSwapped = Boolean(todayVehicle?.registration);
  const tickets = driver.activeMaintenanceTickets || [];
  if (!isSwapped && !tickets.length) return null;

  const ticket = tickets.find(item => item.maintenanceState?.active || item.swapAssignment?.active) || tickets[0];
  const state = ticket?.maintenanceState;
  const original = todayVehicle?.originalVehicle?.registration || ticket?.vehicle || driver.vehicle?.registration || '';
  const returnDate = todayVehicle?.expectedReturnDate || state?.expectedReturnDate || todayVehicle?.endDate || '';
  const daysUsed = todayVehicle?.daysUsed || ticket?.swapAssignment?.daysUsed || 1;
  const duration = todayVehicle?.durationDays || ticket?.swapAssignment?.durationDays;
  const swapPlate = isSwapped ? todayVehicle.registration : ticket?.swapAssignment?.vehicleRegistration;
  const swapModel = isSwapped ? todayVehicle.model : ticket?.swapAssignment?.vehicleModel;
  const severity = state?.severity ? `${state.severity} ` : '';

  const title = state?.active
    ? tx(
      `Vehicle ${original} is in ${severity}maintenance${returnDate ? ` till ${formatShortDate(returnDate)}` : ''}`,
      `गाड़ी ${original} मरम्मत में है${returnDate ? ` (${formatShortDate(returnDate)} तक)` : ''}`
    )
    : swapPlate
      ? tx(`Temporary replacement car: ${swapPlate}`, `कुछ समय के लिए बदली गाड़ी: ${swapPlate}`)
      : tx(`Maintenance ticket open for ${original}`, `${original} का मरम्मत टिकट खुला है`);

  const details = swapPlate
    ? [
      tx(`Your replacement vehicle is ${swapPlate}`, `आपको दी गई गाड़ी ${swapPlate}`) + (swapModel ? ` (${swapModel})` : ''),
      duration ? tx(`Day ${daysUsed} of ${duration}`, `${duration} में से दिन ${daysUsed}`) : ''
    ]
    : [
      state?.workshop ? `${tx('Workshop', 'वर्कशॉप')}: ${state.workshop}` : '',
      state?.estimatedDays ? tx(`About ${state.estimatedDays} day(s)`, `लगभग ${state.estimatedDays} दिन`) : ''
    ];
  const body = details.filter(Boolean).join(' · ');

  return (
    <Card style={s.banner}>
      <View style={s.bannerHead}>
        <Icon name="alert-triangle" size={22} color={colors.amber} />
        <View style={s.flex}>
          <Text style={s.bannerTitle}>{title}</Text>
          {body ? <Text style={s.bannerBody}>{body}</Text> : null}
        </View>
      </View>
      <Button title={t('viewMaintenanceSos')} variant="outline" onPress={onPress} />
    </Card>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  welcome: { ...type.body, color: colors.onNavySoft },
  name: { ...type.title, color: colors.onNavy },
  heroVehicle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, marginTop: space.md },
  heroText: { ...type.body, color: colors.onNavySoft, flexShrink: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  banner: { backgroundColor: colors.amberTint, gap: space.md },
  bannerHead: { flexDirection: 'row', gap: space.md },
  bannerTitle: { ...type.strong, color: colors.amber },
  bannerBody: { ...type.small, color: colors.amber, marginTop: 2 },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  checkText: { ...type.body, flex: 1, color: colors.ink }
});
