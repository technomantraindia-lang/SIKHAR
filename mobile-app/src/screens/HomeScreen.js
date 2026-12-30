import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Card, Icon, MoneyRow, Notice, Pill, Plate, Screen, SectionTitle, TextButton } from '../components/ui';
import { useDriver } from '../context/DriverContext';
import { useLanguage } from '../context/LanguageContext';
import { centred, colors, font, onNavyTones, radius, space, type } from '../theme';
import { cleanText, dedupeDriverTransactions, formatInr, formatLedgerDate, parseEscrowAmount } from '../utils/driverPortalUtils';
import { getDues } from '../utils/invoicePdf';

const STATUS_STYLE = {
  green: { bg: colors.greenTint, fg: colors.green },
  amber: { bg: colors.amberTint, fg: colors.amber },
  red: { bg: colors.redTint, fg: colors.red },
  blue: { bg: colors.blueTint, fg: colors.blue },
  purple: { bg: '#f3e8ff', fg: '#6d28d9' },
  gray: { bg: colors.bg, fg: colors.inkSoft }
};

const isCreditTx = item => cleanText(item.amount).startsWith('+') || String(item.category || '').toLowerCase() === 'credit';

function DashboardModuleCard({ icon, label, value, tone = 'blue', badge, onPress }) {
  const palette = STATUS_STYLE[tone] || STATUS_STYLE.blue;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, value].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [s.moduleCard, pressed && s.moduleCardPressed]}
    >
      <View style={s.moduleTop}>
        <View style={[s.moduleIconBox, { backgroundColor: palette.bg }]}>
          <Icon name={icon} size={22} color={palette.fg} />
        </View>
        {badge ? (
          <View style={[s.moduleBadge, { backgroundColor: palette.bg }]}>
            <Text style={[s.moduleBadgeText, { color: palette.fg }]} numberOfLines={1}>{badge}</Text>
          </View>
        ) : (
          <Icon name="chevron-forward" size={16} color={colors.faint} />
        )}
      </View>
      <View style={s.moduleBody}>
        <Text style={s.moduleLabel} numberOfLines={1}>{label}</Text>
        <Text style={[s.moduleInfo, tone !== 'blue' && tone !== 'gray' && { color: palette.fg }]} numberOfLines={2}>
          {value}
        </Text>
      </View>
    </Pressable>
  );
}

function QuickActionPill({ icon, label, tone = 'blue', badgeCount = 0, onPress }) {
  const palette = STATUS_STYLE[tone] || STATUS_STYLE.blue;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [s.quickAction, pressed && { opacity: 0.72 }]}
    >
      <View style={[s.quickIconCircle, { backgroundColor: palette.bg }]}>
        <Icon name={icon} size={20} color={palette.fg} />
        {badgeCount > 0 ? (
          <View style={s.quickBadge}>
            <Text style={s.quickBadgeText}>{badgeCount > 9 ? '9+' : badgeCount}</Text>
          </View>
        ) : null}
      </View>
      <Text style={s.quickLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen({ navigation }) {
  const { driver, summary } = useDriver();
  const { lang, setLang, t, tx } = useLanguage();

  const wallet = driver.wallet || {};
  const balance = Number(wallet.spendableBalance || 0);
  const minimum = Number(wallet.lowBalanceThreshold || 500);
  const duesInfo = getDues(driver, summary);
  const dues = duesInfo.total;
  const unpaidCount = duesInfo.unpaid.length;

  const todayPlate = driver.todayVehicle?.registration;
  const regularPlate = driver.vehicle?.registration && driver.vehicle.registration !== 'Unassigned'
    ? driver.vehicle.registration
    : '';
  const plate = todayPlate || regularPlate;
  const vehicleModel = driver.todayVehicle?.model || driver.vehicle?.model || summary?.activeLease?.vehicleModel || '';
  const activeLease = summary?.activeLease || null;
  const depositAmount = parseEscrowAmount(wallet, driver.deal);
  const depositPending = Number(wallet.pendingDepositDues ?? activeLease?.depositPending ?? 0);

  const inRepair = (driver.activeMaintenanceTickets || []).some(ticket => ticket.maintenanceState?.active);
  const isOnLeave = Boolean(summary?.todayOnLeave) || driver.status === 'On Leave';
  const isSuspended = driver.status === 'Suspended';
  const isOnRoad = !isOnLeave && !isSuspended && (Boolean(plate) || driver.status === 'On Duty');

  const statusText = isOnLeave
    ? tx('On Leave', 'छुट्टी पर')
    : isSuspended
      ? tx('Suspended', 'निलंबित')
      : isOnRoad
        ? tx('On Road', 'ड्यूटी पर')
        : tx('Not Assigned', 'गाड़ी आवंटित नहीं');
  const statusTone = isOnLeave ? 'amber' : isSuspended ? 'red' : isOnRoad ? 'green' : 'gray';

  const initials = (driver.name || 'DR')
    .split(/\s+/)
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const walletHealthText = balance < 0
    ? tx('Below ₹0 • Recharge due', 'माइनस बैलेंस')
    : balance < minimum
      ? tx(`Low balance (< ${formatInr(minimum)})`, `कम बैलेंस`)
      : tx('Wallet healthy', 'वॉलेट ठीक है');

  const dealModelText = activeLease?.dealType
    ? (String(activeLease.dealType).toLowerCase().includes('revenue')
      ? tx('Rapido Revenue Share', 'रैपिडो कमाई शेयर')
      : `${tx('Fixed Lease', 'फिक्स्ड लीज़')}${activeLease.rateAmount ? ` • ${formatInr(activeLease.rateAmount)}/${activeLease.billingFrequency || 'day'}` : ''}`)
    : driver.deal?.type || '';

  const recentTx = dedupeDriverTransactions({
    transactionHistory: wallet.transactionHistory,
    recentTransactions: wallet.recentTransactions
  }).slice(0, 3);

  const open = page => () => navigation.navigate(page);

  return (
    <Screen
      hero={
        <LinearGradient
          colors={[colors.night, colors.navy, colors.navySoft]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.heroGradient}
        >
          {/* Identity + Language Switcher Row */}
          <View style={s.heroTopRow}>
            <View style={s.avatarCircle}>
              <Text style={s.avatarText}>{initials || 'DR'}</Text>
            </View>
            <View style={s.heroIdentity}>
              <Text style={s.greetingText}>
                {tx('Welcome back', 'नमस्ते')}
                {driver.id ? ` • ${driver.id}` : ''}
              </Text>
              <Text style={s.driverName} numberOfLines={1}>
                {driver.name || tx('Driver', 'ड्राइवर')}
              </Text>
              <View style={s.statusRow}>
                <Pill onNavy text={statusText} tone={statusTone} />
              </View>
            </View>

            {/* Quick Language Switch Pill */}
            <View style={s.langToggle} accessibilityLabel={tx('Language', 'भाषा')}>
              {[
                { id: 'en', label: 'EN' },
                { id: 'hi', label: 'हिंदी' }
              ].map(opt => {
                const active = lang === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setLang(opt.id)}
                    style={[s.langBtn, active && s.langBtnActive]}
                  >
                    <Text style={[s.langBtnText, active && s.langBtnTextActive]}>{opt.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 2-Pocket Hero Financial Card */}
          <View style={s.heroFinanceGlass}>
            <Pressable style={s.financeHalf} onPress={open('Wallet')} accessibilityRole="button">
              <View style={s.financeHead}>
                <Icon name="wallet-outline" size={14} color={colors.onNavySoft} />
                <Text style={s.financeLabel}>{tx('Wallet Balance', 'वॉलेट बैलेंस')}</Text>
              </View>
              <Text
                style={[s.financeValue, balance < 0 && { color: onNavyTones.red }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatInr(balance)}
              </Text>
              <Text
                style={[
                  s.financeHint,
                  { color: balance < 0 ? onNavyTones.red : balance < minimum ? onNavyTones.amber : onNavyTones.green }
                ]}
                numberOfLines={1}
              >
                {walletHealthText}
              </Text>
            </Pressable>

            <View style={s.financeDivider} />

            <Pressable style={s.financeHalf} onPress={open('Invoices')} accessibilityRole="button">
              <View style={s.financeHead}>
                <Icon name="receipt-outline" size={14} color={colors.onNavySoft} />
                <Text style={s.financeLabel}>{tx('Pending Dues', 'बकाया राशि')}</Text>
              </View>
              <Text
                style={[s.financeValue, { color: dues > 0 ? onNavyTones.amber : onNavyTones.green }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatInr(dues)}
              </Text>
              <Text
                style={[s.financeHint, { color: dues > 0 ? onNavyTones.amber : onNavyTones.green }]}
                numberOfLines={1}
              >
                {dues > 0
                  ? tx(`${unpaidCount || 1} pending • Tap to pay`, `भुगतान करें →`)
                  : tx('All cleared', 'कोई बकाया नहीं')}
              </Text>
            </Pressable>
          </View>
        </LinearGradient>
      }
    >
      {/* Status Alerts when relevant */}
      {isOnLeave ? (
        <Notice
          tone="green"
          text={tx('Your leave is approved for today. Daily lease rent is paused.', 'आज आपकी छुट्टी स्वीकृत है। आज का लीज़ किराया नहीं कटेगा।')}
        />
      ) : null}
      {inRepair ? (
        <Notice
          tone="amber"
          text={todayPlate
            ? tx(`Your regular car is in workshop. Replacement car ${todayPlate} is active.`, `आपकी नियमित गाड़ी वर्कशॉप में है। बदली गाड़ी ${todayPlate} चालू है।`)
            : tx('Your assigned vehicle has an active maintenance ticket.', 'आपकी गाड़ी मेंटिनेंस टिकट में है।')}
        />
      ) : null}

      {/* Assigned Vehicle & Lease Summary Card */}
      <Pressable
        onPress={open('Leases')}
        accessibilityRole="button"
        style={({ pressed }) => [s.vehicleCard, pressed && { opacity: 0.85 }]}
      >
        <View style={s.vehicleCardTop}>
          <View style={s.vehicleTitleRow}>
            <View style={[s.vehicleIconWrap, { backgroundColor: plate ? colors.blueTint : colors.bg }]}>
              <Icon name="car-sport" size={20} color={plate ? colors.blue : colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.vehicleEyebrow}>
                {todayPlate
                  ? tx("TODAY'S REPLACEMENT VEHICLE", 'आज की बदली गाड़ी')
                  : tx('ASSIGNED VEHICLE & LEASE', 'आवंटित गाड़ी और लीज़')}
              </Text>
              <Text style={s.vehicleModelText} numberOfLines={1}>
                {plate
                  ? (vehicleModel || tx('Commercial Fleet Vehicle', 'कमर्शियल फ्लीट वाहन'))
                  : tx('No Vehicle Assigned Yet', 'अभी कोई गाड़ी आवंटित नहीं')}
              </Text>
            </View>
          </View>
          {plate ? <Plate number={plate} /> : <Icon name="chevron-forward" size={18} color={colors.faint} />}
        </View>

        {plate ? (
          <View style={s.vehicleMetaStrip}>
            {dealModelText ? (
              <Pill tone="blue" text={dealModelText} />
            ) : null}
            {depositAmount > 0 ? (
              <Pill
                tone={depositPending > 0 ? 'amber' : 'green'}
                text={depositPending > 0
                  ? tx(`Deposit Pending ${formatInr(depositPending)}`, `डिपॉज़िट बाकी ${formatInr(depositPending)}`)
                  : tx(`Security Deposit ${formatInr(depositAmount)}`, `सिक्योरिटी डिपॉज़िट ${formatInr(depositAmount)}`)}
              />
            ) : null}
          </View>
        ) : (
          <Text style={s.vehicleEmptyHint}>
            {tx('Tap to view past leases or assigned vehicle details once allocated.', 'गाड़ी मिलने पर विवरण और पिछली लीज़ यहाँ देखें।')}
          </Text>
        )}
      </Pressable>

      {/* Quick Actions Strip */}
      <Card style={s.quickCard}>
        <View style={s.quickRow}>
          <QuickActionPill
            icon="receipt-outline"
            label={tx('Invoices', 'चालान')}
            tone={dues > 0 ? 'red' : 'blue'}
            badgeCount={unpaidCount}
            onPress={open('Invoices')}
          />
          <QuickActionPill
            icon="calendar-outline"
            label={tx('Leave', 'छुट्टी')}
            tone="green"
            onPress={open('Leaves')}
          />
          <QuickActionPill
            icon="car-sport-outline"
            label={tx('Vehicle', 'गाड़ी')}
            tone="amber"
            onPress={open('Leases')}
          />
          <QuickActionPill
            icon="headset-outline"
            label={tx('Support', 'सहायता')}
            tone="purple"
            onPress={open('Support')}
          />
        </View>
      </Card>

      {/* Main Modules Grid */}
      <View>
        <SectionTitle title={tx('Driver Services', 'ड्राइवर सेवाएं')} />
        <View style={s.modulesGrid}>
          <DashboardModuleCard
            icon="wallet-outline"
            label={tx('Smart Wallet', 'स्मार्ट वॉलेट')}
            value={formatInr(balance)}
            tone={balance < 0 ? 'red' : balance < minimum ? 'amber' : 'green'}
            badge={balance < minimum ? tx('Low', 'कम') : tx('Healthy', 'ठीक')}
            onPress={open('Wallet')}
          />
          <DashboardModuleCard
            icon="receipt-outline"
            label={t('invoicesTab')}
            value={dues > 0
              ? tx(`${formatInr(dues)} payable`, `${formatInr(dues)} बकाया`)
              : tx('Nothing to pay', 'कोई बकाया नहीं')}
            tone={dues > 0 ? 'red' : 'green'}
            badge={dues > 0 ? tx('Due', 'बकाया') : tx('Clear', 'साफ़')}
            onPress={open('Invoices')}
          />
          <DashboardModuleCard
            icon="car-sport-outline"
            label={tx('My Vehicle', 'मेरी गाड़ी')}
            value={plate
              ? (todayPlate ? `${plate} (${tx('Swap', 'बदली')})` : inRepair ? `${plate} (${tx('Repair', 'मरम्मत')})` : plate)
              : tx('Unassigned', 'आवंटित नहीं')}
            tone={todayPlate || inRepair ? 'amber' : plate ? 'blue' : 'gray'}
            onPress={open('Leases')}
          />
          <DashboardModuleCard
            icon="calendar-outline"
            label={tx('Leave Requests', 'छुट्टी अनुरोध')}
            value={isOnLeave ? tx('On leave today', 'आज छुट्टी है') : tx('Apply or check status', 'छुट्टी के लिए आवेदन करें')}
            tone={isOnLeave ? 'green' : 'blue'}
            onPress={open('Leaves')}
          />
          <DashboardModuleCard
            icon="person-outline"
            label={t('profile')}
            value={tx('KYC, DL & profile', 'केवाईसी व दस्तावेज़')}
            tone="purple"
            onPress={open('Profile')}
          />
          <DashboardModuleCard
            icon="construct-outline"
            label={tx('Help & Breakdown', 'सहायता व SOS')}
            value={tx('Call hub or report issue', 'कॉल करें या शिकायत दर्ज करें')}
            tone="amber"
            onPress={open('Support')}
          />
        </View>
      </View>

      {/* Recent Wallet Activity */}
      <View>
        <SectionTitle
          title={tx('Recent Activity', 'हाल के लेन-देन')}
          right={<TextButton title={tx('See all', 'सभी देखें')} onPress={open('Wallet')} />}
        />
        <Card style={s.activityCard}>
          {recentTx.length === 0 ? (
            <View style={s.activityEmpty}>
              <Icon name="time-outline" size={20} color={colors.faint} />
              <Text style={type.small}>{tx('No wallet activity recorded yet', 'अभी तक कोई लेन-देन नहीं है')}</Text>
            </View>
          ) : (
            recentTx.map((item, idx) => {
              const credit = isCreditTx(item);
              const txStatus = cleanText(item.status || '');
              return (
                <MoneyRow
                  key={item.id || `${idx}-${item.date}`}
                  icon={credit ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                  tone={credit ? 'green' : 'red'}
                  title={cleanText(item.type || (credit ? tx('Wallet credit', 'जमा') : tx('Charge', 'खर्च')))}
                  subtitle={formatLedgerDate(item.date)}
                  amount={cleanText(item.amount || '₹0')}
                  amountColor={credit ? colors.green : colors.ink}
                  note={txStatus}
                  last={idx === recentTx.length - 1}
                  onPress={open('Wallet')}
                />
              );
            })
          )}
        </Card>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  heroGradient: {
    marginHorizontal: -space.lg,
    marginTop: -space.xs,
    marginBottom: -20,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: 22,
    gap: space.lg
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.blue,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: {
    ...centred,
    fontFamily: font.bold,
    fontSize: 16,
    color: '#fff'
  },
  heroIdentity: {
    flex: 1,
    gap: 1
  },
  greetingText: {
    fontFamily: font.regular,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.onNavySoft
  },
  driverName: {
    fontFamily: font.bold,
    fontSize: 19,
    lineHeight: 25,
    color: colors.onNavy
  },
  statusRow: {
    marginTop: 2
  },
  langToggle: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.onNavyLine,
    padding: 3,
    gap: 2
  },
  langBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.sm
  },
  langBtnActive: {
    backgroundColor: colors.blue
  },
  langBtnText: {
    ...centred,
    fontFamily: font.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.onNavySoft
  },
  langBtnTextActive: {
    color: '#fff'
  },
  heroFinanceGlass: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: colors.onNavyLine,
    borderRadius: radius.lg,
    paddingVertical: space.md,
    paddingHorizontal: space.md
  },
  financeHalf: {
    flex: 1,
    paddingHorizontal: space.xs,
    gap: 2
  },
  financeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  financeLabel: {
    ...centred,
    fontFamily: font.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.onNavySoft
  },
  financeValue: {
    fontFamily: font.bold,
    fontSize: 23,
    lineHeight: 30,
    color: '#fff',
    fontVariant: ['tabular-nums'],
    marginTop: 2
  },
  financeHint: {
    fontFamily: font.medium,
    fontSize: 12,
    lineHeight: 16
  },
  financeDivider: {
    width: 1,
    backgroundColor: colors.onNavyLine,
    marginHorizontal: space.sm
  },
  vehicleCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.md,
    elevation: 2,
    shadowColor: colors.night,
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 }
  },
  vehicleCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md
  },
  vehicleTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md
  },
  vehicleIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  vehicleEyebrow: {
    fontFamily: font.semibold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.6,
    color: colors.muted
  },
  vehicleModelText: {
    fontFamily: font.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink
  },
  vehicleMetaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
    paddingTop: space.xs,
    borderTopWidth: 1,
    borderTopColor: colors.line
  },
  vehicleEmptyHint: {
    ...type.small,
    color: colors.muted
  },
  quickCard: {
    paddingVertical: space.md,
    paddingHorizontal: space.sm
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    gap: 6
  },
  quickIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center'
  },
  quickBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#fff'
  },
  quickBadgeText: {
    fontFamily: font.bold,
    fontSize: 10,
    lineHeight: 13,
    color: '#fff'
  },
  quickLabel: {
    fontFamily: font.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.ink
  },
  modulesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
    marginTop: space.sm
  },
  moduleCard: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.md,
    minHeight: 122,
    justifyContent: 'space-between',
    elevation: 2,
    shadowColor: colors.night,
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 }
  },
  moduleCardPressed: {
    backgroundColor: colors.blueTint,
    borderColor: colors.blue
  },
  moduleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm
  },
  moduleIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  moduleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill
  },
  moduleBadgeText: {
    ...centred,
    fontFamily: font.semibold,
    fontSize: 11,
    lineHeight: 15
  },
  moduleBody: {
    gap: 2
  },
  moduleLabel: {
    fontFamily: font.semibold,
    fontSize: 15.5,
    lineHeight: 21,
    color: colors.ink
  },
  moduleInfo: {
    fontFamily: font.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.muted
  },
  activityCard: {
    paddingVertical: space.xs,
    paddingHorizontal: space.lg,
    marginTop: space.sm
  },
  activityEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.lg
  }
});
